// A short on a canvas of cards made by hand: first which story it tells, then its plan — the cuts, and what they are made of — then the same cuts as cards.
// What a plan holds, where its cards stand and what is made next: read by the screen and the server alike.
import { kindOf } from './canvas-direct.js';
import { FPS, MV_RATIOS, SONG_CUT, SONG_CUTS, SORTS } from './canvas-mv.js';

export const SHORT_LENGTHS = Object.freeze([30, 45, 60]);
/** What a cut may last, in seconds. */
export const CUT = Object.freeze({ least: 2, most: 15, step: .5, usual: 4 });
export const MATERIAL_KINDS = Object.freeze(['person', 'clothes', 'place', 'thing']);
export const MOST = Object.freeze({ cuts: 20, materials: 16, uses: 7 });

const plain = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value), ID = /^[A-Za-z0-9_-]{1,60}$/;
const text = (value, most) => typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, most) : '';
const rows = value => Array.isArray(value) ? value.filter(plain) : [];
export const cutSeconds = value => Math.min(CUT.most, Math.max(CUT.least, Math.round((Number(value) || CUT.usual) / CUT.step) * CUT.step));
/** A line without the quotes it may have been written in. */
export const bareLine = value => text(value, 300).replace(/^["“”'‘’「『]+|["“”'‘’」』]+$/g, '').replace(/["“”]/g, "'").trim();

/** A video cut to a song (canvas-mv.js), and not a short that tells a story. */
export const isSong = plan => plan?.kind === 'mv';
const songSeconds = value => Math.round(Math.min(SONG_CUT.most, Math.max(SONG_CUT.least, Number(value) || SONG_CUT.usual)) * FPS) / FPS;
/** A plan as it is kept: only what a plan has, every cut made of things that are there. `cards`: the cards a material may stand for. */
export function cleanPlan(raw, cards = []) {
  const sung = isSong(raw), kinds = sung ? [...MATERIAL_KINDS, 'dance'] : MATERIAL_KINDS;
  const ids = new Set(), fresh = (id, letter, at) => { let key = ID.test(id || '') ? id : letter + (at + 1); for (let n = 1; ids.has(key); n += 1) key = `${letter}${at + 1}x${n}`; ids.add(key); return key; };
  // (A dance is only ever a video the person brought.)
  const materials = rows(raw?.materials).filter(row => row.kind !== 'dance' || cards.includes(row.card)).slice(0, MOST.materials).map((row, at) => ({ id: fresh(row.id, 'm', at), kind: kinds.includes(row.kind) ? row.kind : 'thing', name: text(row.name, 60), tell: text(row.tell, 400), ...(cards.includes(row.card) ? { card: row.card } : {}) }));
  const known = new Map(materials.map(row => [row.id, row]));
  const dances = materials.some(row => row.kind === 'dance'), cuts = rows(raw?.cuts).slice(0, sung ? SONG_CUTS : MOST.cuts).map((row, at) => {
    const uses = [...new Set(Array.isArray(row.uses) ? row.uses : [])].filter(id => known.has(id)).slice(0, MOST.uses), line = bareLine(row.line), people = uses.filter(id => known.get(id).kind === 'person'), who = people.includes(row.who) ? row.who : people[0];
    // (A danced cut follows the dance the person brought, also when nobody said so.)
    if (sung) { const sort = SORTS.includes(row.sort) && (row.sort !== 'dance' || dances) ? row.sort : 'scene', dance = materials.find(one => one.kind === 'dance')?.id, made = uses.filter(id => known.get(id).kind !== 'dance');
      return { id: fresh(row.id, 'c', at), what: text(row.what, 400), line: '', seconds: songSeconds(row.seconds), uses: sort === 'dance' ? [...made, uses.find(id => known.get(id).kind === 'dance') || dance] : made, sort, ...(Number(row.until) > 0 ? { until: Number(row.until) } : {}) }; }
    return { id: fresh(row.id, 'c', at), what: text(row.what, 400), line, seconds: cutSeconds(row.seconds), uses, ...(line && who ? { who } : {}) }; });
  return { ...(sung ? { kind: 'mv', ratio: MV_RATIOS.includes(raw.ratio) ? raw.ratio : MV_RATIOS[0] } : {}), title: text(raw?.title, 120), story: text(raw?.story, 600), limit: SHORT_LENGTHS.includes(Number(raw?.limit)) ? Number(raw.limit) : SHORT_LENGTHS[0], materials, cuts };
}
/** The stories a short can be of, for the person to choose from; one that was cut up keeps its plan. */
export const STORIES = 3;
export const cleanStories = raw => rows(raw).map(row => ({ title: text(row.title, 80), story: text(row.story, 300), end: text(row.end, 160) })).filter(row => row.title && row.story).slice(0, STORIES);
/** A story is still to be chosen. */
export const choosingStory = short => Boolean(short?.stories && !short.cuts.length);
export const planSeconds = plan => plan.cuts.reduce((sum, cut) => sum + cut.seconds, 0);
/** Longer than was asked for by more than a little. */
export const overLong = plan => planSeconds(plan) > plan.limit * 1.15;
/** The materials some cut is made of, in the order of the cuts they first go into. */
export const usedMaterials = plan => plan.cuts.flatMap(cut => cut.uses).filter((id, at, all) => all.indexOf(id) === at).map(id => plan.materials.find(row => row.id === id)).filter(Boolean);
/** The first few words of a cut, as its card's title. */
export const cutTitle = (cut, at) => { const first = cut.what.split(/[.。!?]/)[0].trim(); return `${at + 1} ${first.length > 34 ? first.slice(0, 33).trimEnd() + '…' : first}`.trim(); };
/** What a material's card holds until the direction is written. */
export const materialWords = row => row.kind === 'person' ? row.tell || row.name : [row.name, row.tell].filter(Boolean).join(': ');
/** The words of a cut as the person wrote them, line and all: what its card holds until the direction is written. */
export const cutWords = cut => [cut.what, cut.line ? `He or she says: "${cut.line}"` : ''].filter(Boolean).join(' ');

/** Lays things side by side in their order as near as can be to where they want to be: those that would stand on one another share the room round the middle of what they want. */
export function sideBySide(wanted, [left, right]) {
  const blocks = [];
  for (const row of wanted) {
    let block = { rows: [row], w: row.w, sum: row.want - row.w / 2 }; // (sum: where its rows want its left edge, all together)
    const start = one => Math.max(left, Math.min(right - one.w, one.sum / one.rows.length));
    while (blocks.length && start(blocks.at(-1)) + blocks.at(-1).w > start(block)) { const before = blocks.pop(); block = { rows: [...before.rows, ...block.rows], w: before.w + block.w, sum: before.sum + block.sum - before.w * block.rows.length }; }
    block.start = start(block); blocks.push(block);
  }
  return blocks.flatMap(({ rows, start }) => { let edge = start; return rows.map(row => { edge += row.w; return { ...row, at: edge - row.w / 2 }; }); });
}
/** Eight cuts stand in one row, more in two. */
export const cutRows = cuts => cuts.length > 8 ? [cuts.slice(0, Math.ceil(cuts.length / 2)), cuts.slice(Math.ceil(cuts.length / 2))] : [cuts];
const CARD = { w: 300, gap: 56, foot: 26 }, WIDE = { person: 190, clothes: 200, place: 340, thing: 200 };
const MATERIAL_SHAPES = Object.freeze({ person: '3:4', clothes: '1:1', place: '16:9', thing: '1:1' });
/** The steps that lay a card for each of these materials. */
export const materialOps = rows => rows.map(row => ({ op: 'add', ref: 'm_' + row.id, title: row.name, ...(row.kind === 'person' ? { kind: 'person', values: { prompt: materialWords(row) } } : { kind: 'image', values: { prompt: materialWords(row), shape: MATERIAL_SHAPES[row.kind] } }) }));
/** Where the cards of a short stand on the canvas: the cuts in their row or rows, the film at their end, and under them what they are made of. */
export function shortSpots(plan) {
  const lines = cutRows(plan.cuts), spots = {}, high = Math.round(CARD.w * 16 / 9) + CARD.foot, step = CARD.w + CARD.gap, long = lines[0].length * step, middle = {};
  lines.forEach((line, row) => line.forEach((cut, at) => { spots[cut.id] = { x: at * step, y: row * (high + 80), w: CARD.w }; middle[cut.id] = at * step + CARD.w / 2; }));
  spots.film = { x: long + 40, y: lines.length > 1 ? Math.round((high + 80) / 2) : 0, w: CARD.w };
  const bottom = lines.length * (high + 80) + 110, wanted = usedMaterials(plan).map(row => { const mine = plan.cuts.filter(cut => cut.uses.includes(row.id)); return { id: row.id, w: WIDE[row.kind] + 70, want: mine.reduce((sum, cut) => sum + middle[cut.id], 0) / mine.length }; }).sort((a, b) => a.want - b.want);
  const width = wanted.reduce((sum, row) => sum + row.w, 0), over = Math.max(0, width - long);
  for (const row of sideBySide(wanted, [-35 - over / 2, long + over / 2])) spots[row.id] = { x: Math.round(row.at - (row.w - 70) / 2), y: bottom, w: row.w - 70 };
  return spots;
}

/** What a card shows now, or null. */
const shownOf = (board, id) => (board.takes?.[id] || []).find(take => take.id === board.shown?.[id]) || null;
const holds = card => Boolean(card.characterId || card.assetId || card.fileId);
/** The cards of a laid-out short that are still on the canvas: what it is made of, its cuts in the order the film plays them, the film. */
export function shortCards(board) {
  const at = id => board.nodes.find(card => card.id === id), { cards = {}, materials = [], cuts = [], film } = board.short || {}, end = at(film);
  const clips = end ? board.wires.filter(wire => wire.to === end.id && wire.role === 'clip').map(wire => at(wire.from)) : cuts.map(cut => at(cards[cut.id]));
  return { materials: materials.map(row => at(cards[row.id])).filter(Boolean), cuts: clips.filter(card => card && kindOf(card) === 'video'), film: end || null };
}
/** Several come of a face and of a place, for the person to choose from. */
const TRIES = { person: 4, place: 3 };
/** What has to be made or chosen next: { make, count, choose }, { wait: [cards to choose at] }, or null when the film stands. */
export function nextOfShort(board) {
  const { materials, cuts, film } = shortCards(board), kinds = Object.fromEntries((board.short.materials || []).map(row => [board.short.cards?.[row.id], row.kind]));
  for (const card of materials) if (!holds(card) && !(board.takes?.[card.id] || []).length) return { make: card.id, count: TRIES[kinds[card.id]] || 1, choose: Boolean(TRIES[kinds[card.id]]) };
  const wait = choicesOf(board); if (wait.length) return { wait };
  for (const card of cuts) if (!shownOf(board, card.id)) return { make: card.id, cut: true };
  if (!film || cuts.length < 2) return null;
  // (Joined anew when a cut has a newer take, or another of its takes was chosen.)
  const made = shownOf(board, film.id), clips = (made?.inputs || []).filter(row => row.role === 'clip'), same = (card, at) => { const { at: when, promptId, index } = shownOf(board, card.id); return clips[at]?.from === card.id && when <= made.at && (!promptId || !clips[at].key || clips[at].key === `${promptId}:${index}`); };
  return made && clips.length === cuts.length && cuts.every(same) ? null : { make: film.id, film: true };
}
/** The cards that wait for the person's choice: a face not chosen yet, a place not looked at. */
export function choicesOf(board) {
  const { materials } = shortCards(board), asked = board.short?.choosing || [];
  return materials.filter(card => (board.takes?.[card.id] || []).length && (kindOf(card) === 'person' ? !shownOf(board, card.id) && board.takes[card.id].some(take => take.fresh) : asked.includes(card.id) && board.takes[card.id].length > 1)).map(card => card.id);
}
/** How far the cuts are: how many there are and how many are made. */
export function shortProgress(board) { const { cuts } = shortCards(board); return { all: cuts.length, made: cuts.filter(card => shownOf(board, card.id)).length }; }
