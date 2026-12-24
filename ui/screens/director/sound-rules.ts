// The film's clock: where each cut plays, and where its sound lies. The sound is kept on the joining card ("sound"), placed by cut
// and not by second, so that it stays where it belongs when a cut's length changes.
import type { Bed, Card, JoinSound } from '../../data/director-types.ts';
import type { Desk } from './desk.ts';
import { useOf } from './direct.ts';
import { shownTake } from '../../data/director-board.ts';
import { cutNumber } from './rules.ts';
import { tr } from './words.ts';

export const LEVELS: Record<string, number> = { talk: 0, amb: -5, music: -14, duck: 8 };
/** The shortest a cut is used for; how near an edge something lands on it; how long before and after the lines music goes down. */
export const LEAST = .5;
const SNAP = .4, DOWN = .3, UP = .6;
export type Row = { id: string; card: Card; at: number; seconds: number; before: number; after: number; made: boolean; guess?: boolean };
export type Stretch = { from: number; to: number };
type Music = NonNullable<JoinSound['music']>;
export const tenth = (value: number) => Math.round(value * 10) / 10;
export const speaks = (card: Card) => /["“”「『][^"“”」』]{2,}["”」』]/.test(card.prompt || '');
/** The cut a card's name begins with, as a number. */
export const cutNo = (card: Card) => /^C(\d{1,3})\b/.test(card.title) ? parseInt(cutNumber(card.title), 10) : 0;
const inside = (value: number) => Math.max(0, Math.min(1, value));

/** The frames of a made cut the film uses: as it was trimmed in the film, or else on its own card. */
const joinUse = (desk: Desk, join: Card | null, card: Card) => desk.board!.wires.find(wire => wire.from === card.id && wire.to === join?.id)?.use || useOf(desk.board!, card);
export class FilmClock {
  readonly rows: Row[];
  /** `held` is the cut whose end is being dragged, and how much of it is used now. */
  constructor(desk: Desk, join: Card | null, held?: { id: string; seconds: number }) {
    const view = desk.view, cut = (card: Card) => card.kind === 'video' && !card.ambience && view.live(card), joined = join ? view.inputs(join).filter(cut) : [];
    // What the joining card joins, in its order; before it joins anything, the videos titled as cuts.
    const cards = joined.length ? joined : desk.board!.nodes.filter(card => cut(card) && card.mode !== 'join' && cutNo(card) > 0).sort((a, b) => cutNo(a) - cutNo(b));
    const laid = join ? view.result(join)?.spans || [] : [];
    // Exactly as the last joining laid it out while the cuts and what is used of them are the same.
    if (!held && laid.length === cards.length && cards.every((card, index) => laid[index].id === card.id && (laid[index].keep || 0) === (card.keep || 0) && (laid[index].skip ?? null) === (card.skip ?? null) && desk.media(card))) {
      this.rows = laid.map((row, index) => ({ ...row, card: cards[index], made: true }));
      return;
    }
    // Else as near as can be told: a made cut by the length its file was found to have, one not made yet at its plan.
    let at = 0;
    this.rows = cards.map(card => {
      const own = view.result(card), read = desk.lengths.get(desk.media(card)?.key || ''), old = laid.find(row => row.id === card.id), plan = card.seconds || 5, start = at;
      if (!desk.media(card)) { at += plan; return { id: card.id, card, at: start, seconds: plan, before: 0, after: 0, made: false, guess: true }; }
      const length = read || (old ? old.before + old.seconds + old.after : Math.max(own?.seconds || plan, 5.2)), fps = shownTake(desk.board!, card.id)?.fps || 24, use = desk.board!.direct ? joinUse(desk, join, card) : undefined, before = use ? use[0] / fps : (card.skip ?? own?.lead ?? 0) / 24, room = Math.max(LEAST, length - before);
      const keep = held?.id === card.id ? held.seconds : use ? (use[1] - use[0]) / fps : card.keep || 0, seconds = keep > 0 ? Math.min(keep, room) : room;
      at += seconds;
      return { id: card.id, card, at: start, seconds, before, after: Math.max(0, length - before - seconds), made: true, guess: !old && !read };
    });
  }
  get total() { const last = this.rows.at(-1); return last ? last.at + last.seconds : 0; }
  index(id?: string) { return this.rows.findIndex(row => row.id === id); }
  row(id?: string): Row | undefined { return this.rows[this.index(id)]; }
  /** A second on the clock as a cut and how far into it, on the edge of a cut when near one. */
  place(seconds: number) {
    const { rows, total } = this, near = [...rows.map(row => row.at), total].reduce((best, edge) => Math.abs(edge - seconds) < Math.abs(best - seconds) ? edge : best);
    const at = Math.abs(near - seconds) <= SNAP ? near : seconds, row = rows.find(item => at >= item.at && at < item.at + item.seconds) || (at <= 0 ? rows[0] : rows.at(-1)!);
    return { id: row.id, into: tenth(Math.max(0, at - row.at)) };
  }
  musicSpan(music?: Music): Stretch | null {
    const first = this.row(music?.from), last = this.row(music?.to);
    if (!music || !first || !last) return null;
    const from = first.at + Math.min(music.fromAt || 0, first.seconds), to = last.at + (music.toAt === undefined ? last.seconds : Math.min(music.toAt, last.seconds));
    return to > from ? { from, to } : null;
  }
  bedSpan(bed: Bed) {
    const first = this.index(bed.from), last = this.index(bed.to);
    return first >= 0 && last >= first ? { from: this.rows[first].at, to: this.rows[last].at + this.rows[last].seconds, first, last } : null;
  }
  /** The cuts a card names for itself ("C1-C5"). */
  named(cuts = '') {
    const [a, b] = cuts.split('-').map(part => Number(part.slice(1))), rows = this.rows.filter(row => cutNo(row.card) >= a && cutNo(row.card) <= b), last = rows.at(-1);
    return last ? { from: rows[0].at, to: last.at + last.seconds, first: rows[0].id, last: last.id } : null;
  }
  /** How far music and air are lowered under the lines at a moment, from 0 to 1. */
  lowered(t: number) {
    return this.rows.filter(row => speaks(row.card) && !row.card.mute).reduce((most, row) => Math.max(most, Math.min(inside((t - row.at + DOWN) / DOWN), inside((row.at + row.seconds + UP - t) / UP))), 0);
  }
}
/** The first word of a card's name: a cut's number. */
export const short = (card?: Card) => (card?.title || '').split(' ')[0];
/** How long the music takes to come in and go out, within its stretch. */
export const fades = (music: Music, { from, to }: Stretch) => ({ rise: Math.min(music.fadeIn ?? 2, (to - from) / 2), fall: Math.min(music.fadeOut ?? 3, (to - from) / 2) });
/** What the sound of a joining card holds, in one line. */
export function soundSummary(desk: Desk, card: Card) {
  const { sound } = card, { view } = desk;
  if (!sound) return '';
  const music = sound.music, there = new FilmClock(desk, card).musicSpan(music);
  return tr('soundSummary', { music: there ? `${short(view.card(music!.from))}–${short(view.card(music!.to))}` : tr('soundNone'), beds: sound.beds?.length || 0, seams: Object.keys(sound.seams || {}).length });
}
