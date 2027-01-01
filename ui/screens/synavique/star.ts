// The star in Synavique: it sees what is being written and the picture on the stage, may put a word into what is written, and asks what it
// is when none of what came is right, time after time.
import type { Change } from '../../data/ask-star.ts';
import { starFriend } from '../../parts/star/friend.ts';
import { changedText, StarHost, swapped, type Done } from '../../parts/star/host.ts';
import type { Workspace } from './workspace.js';

export class TalkStar extends StarHost {
  #at: Workspace; #asked = ''; #refused = 0;
  constructor(at: Workspace) { super(); this.#at = at; }
  protected usable() { const at = this.#at; return at.active && Boolean(at.ready) && !at.sheet && !at.big && !at.anchor && !at.boardPick && !at.modal(); }
  protected changed() { this.#at.update(); }
  protected get working() { return this.#at.busy; }
  get making() { return 'image' as const; }
  work() { return undefined; }
  /** What is being written; while what came is being turned down, what it came from. */
  words() { const { text } = this.#at.draft; return text.trim() || !this.#at.rejecting ? text : this.#asked; }
  values() { return {}; }
  marks() { return { words: this.#at.input, picture: this.#at.find('.syt-shot[data-pos=centre] .syt-pic') }; }
  change(change: Change): Done | undefined {
    const at = this.#at, { draft } = at, put = change.what === 'words' && swapped(this.words(), change); if (!put || !at.canAttach) return;
    const set = (text: string) => { draft.change(text); at.update(); void at.focusInput(); }; set(put.text);
    return { text: changedText(change), undo: () => { if (at.draft === draft && !draft.pending) set(put.back(draft.text)); } };
  }
  wrote() { starFriend.wrote(this); }
  sent() { starFriend.aside(); this.#asked = this.#at.draft.text.trim() || this.#asked; }
  /** None of what came is right. */
  refused() { this.#refused += 1; if (this.#asked && this.#refused > 1) void starFriend.refused(this, this.#refused + 1); }
  /** Another talk. */
  fresh() { this.#asked = ''; this.#refused = 0; }
}
