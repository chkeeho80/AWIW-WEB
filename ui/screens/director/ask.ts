// The star in an opened card of the canvas: what it sees of the card, what an earlier picture can be in it, and the changes it may put in.
import type { Change } from '../../data/ask-star.ts';
import type { Card, Settings } from '../../data/director-types.ts';
import type { Habit } from '../../data/star-voice.ts';
import type { Earlier } from '../../data/image-assistance.ts';
import { kindOf } from '../../../shared/canvas-direct.js';
import { fileUrl, shownTake } from '../../data/director-board.ts';
import { changedText, habitText, StarHost, swapped } from '../../parts/star/host.ts';
import { starFriend } from '../../parts/star/friend.ts';
import type { Done, Use } from '../../parts/star/host.ts';
import type { Desk } from './desk.ts';
import { editorOf, fromPictures, modelIn, say, shapeOf, sizeFor } from './direct.ts';
import type { EarlierHere } from './earlier.ts';
import { fileStem } from './form.ts';

type Hooks = { desk: () => Desk; card: () => Card | undefined; root: () => ShadowRoot; earlier: () => EarlierHere; /** One of its takes is put on the card. */ choose: (id: string) => void; /** Nothing else has the card. */ free: () => boolean; repaint: () => void };

export class CardStar extends StarHost {
  readonly #at: Hooks;
    /** The card stands aside, words and all. */
  aside = false;
  constructor(at: Hooks) { super(); this.#at = at; }
  protected usable() { const card = this.#at.card(); return Boolean(card) && ['image', 'video'].includes(kindOf(card!)) && this.#at.free(); }
  protected changed() { this.#at.repaint(); }
  protected get working() { return this.#at.desk().view.working(this.#card); }
  /** A take just came out. Beside the one before it from the same words, the star may have a favourite. */
  made() {
    const desk = this.#at.desk(), card = this.#card; if (kindOf(card) !== 'image' || this.#edits) return;
    const now = shownTake(desk.board!, card.id), words = now?.settings.prompt, before = words && (desk.board!.takes?.[card.id] || []).filter(take => take.id !== now.id && !take.fresh && take.fileId && take.settings.prompt === words).sort((a, b) => (b.at || '').localeCompare(a.at || ''))[0]; if (!now?.fileId || !before) return;
    void starFriend.made(this, fileUrl(desk.board!.id, before.fileId!), fileUrl(desk.board!.id, now.fileId!), side => { if (this.#at.card()?.id === card.id) this.#at.choose((side === 'left' ? before : now).id); });
  }
  speak(on: boolean | 'both') { this.aside = Boolean(on); super.speak(on); }
  place() {
    const found = super.place(), side = this.#at.root().querySelector('awiw-open-side')?.getBoundingClientRect(); if (!side) return found; const room = new DOMRect(side.right, 0, innerWidth - side.right, innerHeight);
    return { picture: this.picture() ? new DOMRect(room.x, innerHeight * .69, room.width, innerHeight * .27) : found.picture, room };
  }
  get #card() { return this.#at.card()!; }
  get #edits() { return kindOf(this.#card) === 'image' && fromPictures(this.#at.desk().board!, this.#card); }
  get making() { return kindOf(this.#card) === 'video' ? 'video' as const : 'image' as const; }
  work() { return { kind: 'canvas', id: this.canvas() }; }
  canvas() { return this.#at.desk().board!.id; }
  // (Asked again once a pause in the writing is over, and the card may be shut by then: it has no words.)
  words() { return this.#at.card()?.settings?.prompt || ''; }
  values() {
    const card = this.#card, own = card.settings || {}, { name, choice } = modelIn(this.#at.desk(), card), image = kindOf(card) === 'image', edits = this.#edits;
    const steps = edits ? own.editSteps ?? editorOf(own)?.steps : image ? own.generation?.steps ?? choice?.steps : own.steps, cfg = image && !edits ? own.generation?.cfg ?? choice?.cfg : undefined;
    return { ...(name ? { model: name } : {}), ...(own.width && own.height ? { size: `${own.width} × ${own.height}` } : {}), ...(steps === undefined ? {} : { steps }), ...(cfg === undefined ? {} : { cfg }), loras: (own.loras || []).map(row => ({ name: row.name, strength: row.strengthModel })) };
  }
  marks() {
    const root = this.#at.root(), side = root.querySelector('awiw-open-side')?.shadowRoot;
    return { words: side?.querySelector('textarea.words'), picture: root.querySelector('.big > :is(img, .media)') || root.querySelector('.big'), values: side?.querySelector('.model') };
  }
  named(item: Earlier) { return this.#at.earlier().said(item); }
  short(file: string) { return fileStem(file); }
  uses(item: Earlier): Use[] { const earlier = this.#at.earlier(); return earlier.uses(item).map(use => ({ id: use, label: say('earlierTo.' + use), to: use === 'set' ? 'values' : 'picture', run: () => earlier.useThere(use, item) })); }
  habitual() {
    const card = this.#card, own = card.settings || {}, { choice } = modelIn(this.#at.desk(), card), video = kindOf(card) === 'video'; if (this.#edits) return;
    const size = own.width && own.height ? { size: `${own.width} × ${own.height}` } : {}; return video ? { making: 'video' as const, values: { ...size, ...(own.seconds ? { seconds: own.seconds } : {}) } } : { making: 'image' as const, values: { ...size, ...(choice?.file ? { model: choice.file } : {}), loras: (own.loras || []).map(row => ({ name: row.name, strength: row.strengthModel })) } };
  }
  settle(habit: Habit) {
    const desk = this.#at.desk(), card = this.#card, { id } = card, own = card.settings || {}, { what, value, item } = habit; if (desk.view.working(card)) return;
    if (what === 'model' || what === 'lora') { const earlier = this.#at.earlier(); return item && earlier.uses(item).includes('set') ? () => earlier.useThere('set', item) : undefined; }
    const next: Partial<Settings> = what === 'seconds' ? { seconds: Number(value) } : sizeFor(card, shapeOf(habit), Math.max(own.width || 1024, own.height || 1024)), was = Object.fromEntries(Object.keys(next).map(key => [key, own[key as keyof Settings]]));
    return () => { desk.setValues(card, next); return { text: habitText(habit), undo: () => { const now = desk.view.card(id); if (now) desk.setValues(now, was); } }; };
  }
  settled() { const desk = this.#at.desk(), { id } = this.#card, { prompt: _, ...was } = structuredClone(this.#card.settings || {}); return () => { const card = desk.view.card(id); if (card) desk.setValues(card, was); }; }
  change(change: Change): Done | undefined {
    const desk = this.#at.desk(), card = this.#card, { id } = card, own = card.settings || {}, now = () => desk.view.card(id), put = (values: Partial<Settings>) => { const card = now(); if (card) desk.setValues(card, values); };
    if (desk.view.working(card)) return;
    if (change.what === 'words') {
      const next = swapped(own.prompt || '', change); if (!next) return;
      put({ prompt: next.text }); return { text: changedText(change), undo: () => put({ prompt: next.back(now()?.settings?.prompt || '') }) };
    }
    if (change.what === 'lora') {
      const row = own.loras?.find(row => row.name === change.from); if (!row) return;
      const set = (strengthModel: number, strengthClip: number) => put({ loras: now()?.settings?.loras?.map(row => row.name === change.from ? { ...row, strengthModel, strengthClip } : row) });
      set(change.to, row.strengthClip === row.strengthModel ? change.to : row.strengthClip); return { text: changedText(change, fileStem(change.from)), undo: () => set(row.strengthModel, row.strengthClip) };
    }
    const { what, to } = change, key = this.#edits ? 'editSteps' as const : kindOf(card) === 'video' ? 'steps' as const : '';
    const set = (value: number | undefined) => put(key ? { [key]: value } : { generation: { ...now()?.settings?.generation, [what]: value } }), was = key ? own[key] : own.generation?.[what];
    set(to); return { text: changedText(change), undo: () => set(was) };
  }
}
