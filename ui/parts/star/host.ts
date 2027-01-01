// The star where something is being made. A screen says what is on it and what can be done there; what it says and shows is friend.ts
// and talk.ts.
import { smallPicture } from '../../data/ask-star.ts';
import { deepFocus } from '../base.ts';
import type { Change, Seen, Values, Work } from '../../data/ask-star.ts';
import type { Habit } from '../../data/star-voice.ts';
import type { Earlier } from '../../data/image-assistance.ts';
import { koEn } from '../../../shared/i18n.js';

/** What was just done, and how to take it back. */
export type Done = { text: string; undo: () => void };
/** What an earlier picture can be here. `leave`: the screen goes on without the star. */
export type Use = { id: string; label: string; to: 'picture' | 'values'; run: () => Promise<Done | 'leave' | undefined> };
/** What is written stands in one of these. */
export type Field = HTMLTextAreaElement | HTMLInputElement;
export const isField = (element?: Element | null): element is Field => element instanceof HTMLTextAreaElement || element instanceof HTMLInputElement;
type Marks = { words?: Element | null; picture?: Element | null; values?: Element | null };

/** A picture that is on its way, or already there. */
export type Making = { id: string; ready: (signal: AbortSignal) => Promise<string | undefined> };
type Words = Extract<Change, { what: 'words' }>;
/** The words with one change put in, and those written since with only it taken out again. */
export function swapped(words: string, { from, to }: Words) {
  if (from && !words.includes(from)) return;
  const text = from ? words.replace(from, () => to) : words.trimEnd() + (words.trim() ? /[.,!?]$/.test(words.trimEnd()) ? ' ' : ', ' : '') + to;
  return { text, back: (now: string) => now === text ? words : now.replace(to, () => from) };
}
export const changedText = (change: Change, name = '') => change.what === 'words' ? koEn('글을 바꿨어요.', 'The words are changed.') : koEn(`${name || (change.what === 'steps' ? '단계' : 'CFG')} ${change.was} → ${change.to}로 바꿨어요.`, `${name || (change.what === 'steps' ? 'Steps' : 'CFG')} is now ${change.to}, not ${change.was}.`);

const SHAPES = { portrait: () => koEn('세로로', 'upright'), landscape: () => koEn('가로로', 'wide'), square: () => koEn('정사각으로', 'square') };
/** What they always do, in a word or two. */
export const habitWord = ({ what, value }: Pick<Habit, 'what' | 'value'>) => what === 'shape' ? SHAPES[value as keyof typeof SHAPES]() : what === 'seconds' ? koEn(value + '초로', value + ' seconds') : koEn('늘 쓰던 걸로', 'as usual');
export const habitText = (habit: Habit) => koEn(`좋아, ${habitWord(habit)} 해 둘게.`, `Good, ${habitWord(habit)} it is.`);

export abstract class StarHost {
  /** The screens that are on now. */
  static readonly here = new Set<StarHost>();
  /** It speaks here: beside the work, or with both results in place of the one that stands there. */
  speaking: boolean | 'both' = false;
  constructor() { StarHost.here.add(this); }
  /** It can be talked to about this screen now. */
  protected abstract usable(): boolean;
  protected abstract changed(): void;
  /** What comes out here. */
  abstract get making(): 'image' | 'video' | 'music';
  abstract work(): Work | undefined;
  abstract words(): string;
  abstract values(): Values;
  abstract marks(): Marks;
  named(item: Earlier): { name: string; how: string } { return { name: this.short(item.base), how: '' }; }
  /** A file as its name is shown here. */
  short(file: string) { return file.replace(/^.*[\\/]/, '').replace(/\.[^.]+$/, ''); }
  uses(_item: Earlier): Use[] { return []; }
  /** What it is made with, as it is now: called, it is so again. */
  settled?(): () => void;
  abstract change(change: Change): Done | undefined;
  /** What the work has so far, its model and LoRAs as files; nothing where what they always do says nothing. */
  habitual?(): { values: Values; making: 'image' | 'video' } | undefined;
  /** How it can be made as it always was; nothing when it can not be here. */
  settle?(habit: Habit): (() => Done | undefined | Promise<Done | undefined>) | undefined;
  /** The open room where earlier pictures can rise side by side, and where they go when it is settled. */
  sky?(): DOMRect | undefined;
  kept?(): Element | null;
  #before?: Element | null;
  /** The words a change is about are shown where they stand. */
  point(change?: Change) {
    const { words } = this.marks(); if (!isField(words)) return;
    if (change?.what === 'words') { const from = change.from ? words.value.indexOf(change.from) : words.value.length; if (from < 0) return; this.#before = deepFocus(); words.focus({ preventScroll: true }); words.setSelectionRange(from, from + change.from.length); }
    else if (words.matches(':focus')) { words.setSelectionRange(words.value.length, words.value.length); if (this.#before instanceof HTMLElement) this.#before.focus({ preventScroll: true }); }
  }
  canvas() { return ''; }
  /** The picture on the screen itself, without what is only drawn for it. */
  picture() { const { picture } = this.marks(); return picture instanceof HTMLImageElement || picture instanceof HTMLVideoElement ? picture : null; }
  seen(): Seen { return { words: this.words(), values: this.values(), picture: smallPicture(this.picture()) }; }
  /** Where a picture can be made at a word: sends off what is written now, and `ready` gives its address once it is there. */
  make?(): Promise<Making | undefined>;
  /** The newest picture here from just these words. */
  latest?(words: string): Making | undefined;
  /** One of them is the picture on the screen. */
  show?(id: string): void;
  /** Something is being made here. */
  protected get working() { return false; }
  /** It may speak here now. */
  get free() { return this.usable() && !this.working; }
  /** It can be talked to about this screen, also while something is made. */
  get on() { return this.usable(); }
  speak(on: boolean | 'both') { this.speaking = on; this.changed(); }
  /** Where a picture it brings can stand (in the empty frame, or small to the left of what is there), and the room it has itself. */
  place(): { picture?: DOMRect; room?: DOMRect } {
    const { picture } = this.marks(), box = picture?.getBoundingClientRect(); if (!box?.width) return {}; const room = new DOMRect(box.right, 0, innerWidth - box.right, innerHeight); if (!this.picture()) return { picture: box, room };
    const gap = innerWidth * .015, wide = Math.min(box.width * .6, box.x - innerWidth * .1 - gap * 2, innerHeight * .34); return { room, ...(wide > 120 ? { picture: new DOMRect(box.x - wide - gap, box.y + box.height * .2, wide, wide) } : {}) };
  }
  stop() { StarHost.here.delete(this); }
}
