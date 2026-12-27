// The star is asked where something is being made. A screen says what is on it and what can be done there; the star's own layer
// (ask.ts) does the rest. The star in the corner hands itself over (src/reminique-companion.js) and comes back when it is closed.
import { smallPicture, StarTalk } from '../../data/ask-star.ts';
import type { Change, Values, Work } from '../../data/ask-star.ts';
import type { Earlier } from '../../data/image-assistance.ts';
import { koEn } from '../../../shared/i18n.js';

/** What was just done, and how to take it back. */
export type Done = { text: string; undo: () => void };
/** What an earlier picture can be here. `leave`: the screen goes on without the star. */
export type Use = { id: string; label: string; to: 'picture' | 'values'; run: () => Promise<Done | 'leave' | undefined> };
type Marks = { words?: Element | null; picture?: Element | null; values?: Element | null };
type Asked = { from: DOMRect; shape: number[]; back: () => void };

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

export abstract class StarHost {
  /** The screens that are on now. */
  static readonly here = new Set<StarHost>();
  open = false;
  /** The work stands aside for the star: over as soon as the star turns back, while it still flies. */
  aside = false;
  /** It speaks here by itself: beside the work, or with both results in place of the one that stands there. */
  speaking: boolean | 'both' = false;
  asked?: Asked;
  readonly talk: StarTalk;
  readonly #life = new AbortController();
  constructor(area: string) {
    this.talk = new StarTalk(area); StarHost.here.add(this); this.#life.signal.addEventListener('abort', () => StarHost.here.delete(this));
    window.addEventListener('awiw:ask-star', event => {
      if (!this.open && !this.usable()) return;
      event.preventDefault();
      if (this.open) return this.shut();
      this.asked = (event as CustomEvent<Asked>).detail; this.open = this.aside = true; this.changed();
    }, { signal: this.#life.signal });
  }
  /** The star may be asked here now. */
  protected abstract usable(): boolean;
  protected abstract changed(): void;
  protected abstract root(): ShadowRoot;
  abstract work(): Work | undefined;
  abstract words(): string;
  abstract values(): Values;
  abstract marks(): Marks;
  abstract named(item: Earlier): { name: string; how: string };
  /** A file as its name is shown here. */
  abstract short(file: string): string;
  abstract uses(item: Earlier): Use[];
  abstract change(change: Change): Done | undefined;
  /** The words a change is about are shown where they stand. */
  point(change?: Change) {
    const { words } = this.marks(); if (!(words instanceof HTMLTextAreaElement)) return;
    if (change?.what === 'words') { const from = change.from ? words.value.indexOf(change.from) : words.value.length; if (from < 0) return; words.focus({ preventScroll: true }); words.setSelectionRange(from, from + change.from.length); }
    else if (words.matches(':focus')) { words.setSelectionRange(words.value.length, words.value.length); this.layer?.focusField(); }
  }
  canvas() { return ''; }
  /** The picture on the screen itself, without what is only drawn for it. */
  picture() { const { picture } = this.marks(); return picture instanceof HTMLImageElement || picture instanceof HTMLVideoElement ? picture : null; }
  seen() { return { words: this.words(), values: this.values(), picture: this.talk.sees('picture') ? smallPicture(this.picture()) : undefined }; }
  /** Where a picture can be made at a word: sends off what is written now, and `ready` gives its address once it is there. */
  make?(): Promise<Making | undefined>;
  /** The newest picture here from just these words. */
  latest?(words: string): Making | undefined;
  /** One of them is the picture on the screen. */
  show?(id: string): void;
  /** Something is being made here. */
  protected get working() { return false; }
  /** It may speak here now. */
  get free() { return !this.open && this.usable() && !this.working; }
  speak(on: boolean | 'both') { this.speaking = on; this.changed(); }
  /** Where a picture it brings can stand (in the empty frame, or small to the left of what is there), and the room it has itself. */
  place(): { picture?: DOMRect; room?: DOMRect } {
    const { picture } = this.marks(), box = picture?.getBoundingClientRect(); if (!box?.width) return {}; const room = new DOMRect(box.right, 0, innerWidth - box.right, innerHeight); if (!this.picture()) return { picture: box, room };
    const gap = innerWidth * .015, wide = Math.min(box.width * .6, box.x - innerWidth * .1 - gap * 2, innerHeight * .34); return { room, ...(wide > 120 ? { picture: new DOMRect(box.x - wide - gap, box.y + box.height * .2, wide, wide) } : {}) };
  }
  get layer() { return this.root().querySelector('awiw-ask-star'); }
  /** True while there was something of the star's to put away. */
  escape() { if (!this.open) return false; this.layer?.escape(); return true; }
  shut() { this.layer?.leave(); }
  /** The star turns back: the work has its room and the keyboard at once. */
  turned() { if (!this.aside) return; this.aside = false; this.changed(); const { words } = this.marks(); if (words instanceof HTMLElement) words.focus({ preventScroll: true }); }
  /** The star is back in its corner. */
  gone() { if (!this.open) return; this.turned(); this.open = false; const { asked } = this; this.asked = undefined; asked?.back(); this.changed(); }
  stop() { this.#life.abort(); if (this.open) { this.open = this.aside = false; this.asked?.back(); } }
}
