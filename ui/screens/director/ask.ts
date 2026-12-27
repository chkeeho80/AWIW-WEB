// The star asked in an opened card of the canvas: what it sees of the card, what an earlier picture can be in it, and the changes it may put in.
import type { Change } from '../../data/ask-star.ts';
import type { Card, Settings } from '../../data/director-types.ts';
import type { Earlier } from '../../data/image-assistance.ts';
import { kindOf } from '../../../shared/canvas-direct.js';
import { changedText, StarHost, swapped } from '../../parts/star/host.ts';
import type { Done, Use } from '../../parts/star/host.ts';
import '../../parts/star/ask.ts';
import type { Desk } from './desk.ts';
import { editorOf, fromPictures, modelIn, say } from './direct.ts';
import type { EarlierHere } from './earlier.ts';
import { fileStem } from './form.ts';

type Hooks = { desk: () => Desk; card: () => Card | undefined; root: () => ShadowRoot; earlier: () => EarlierHere; /** Nothing else has the card. */ free: () => boolean; repaint: () => void };

export class CardStar extends StarHost {
  readonly #at: Hooks;
  constructor(at: Hooks) { super('director'); this.#at = at; }
  protected usable() { const card = this.#at.card(); return Boolean(card) && ['image', 'video'].includes(kindOf(card!)) && this.#at.free(); }
  protected changed() { this.#at.repaint(); }
  protected root() { return this.#at.root(); }
  get #card() { return this.#at.card()!; }
  get #edits() { return kindOf(this.#card) === 'image' && fromPictures(this.#at.desk().board!, this.#card); }
  work() { return { kind: 'canvas', id: this.canvas() }; }
  canvas() { return this.#at.desk().board!.id; }
  words() { return this.#card.settings?.prompt || ''; }
  values() {
    const card = this.#card, own = card.settings || {}, { name, choice } = modelIn(this.#at.desk(), card), image = kindOf(card) === 'image', edits = this.#edits;
    const steps = edits ? own.editSteps ?? editorOf(own)?.steps : image ? own.generation?.steps ?? choice?.steps : own.steps, cfg = image && !edits ? own.generation?.cfg ?? choice?.cfg : undefined;
    return { ...(name ? { model: name } : {}), ...(own.width && own.height ? { size: `${own.width} × ${own.height}` } : {}), ...(steps === undefined ? {} : { steps }), ...(cfg === undefined ? {} : { cfg }), loras: (own.loras || []).map(row => ({ name: row.name, strength: row.strengthModel })) };
  }
  marks() {
    const root = this.root(), side = root.querySelector('awiw-open-side')?.shadowRoot;
    return { words: side?.querySelector('textarea.words'), picture: root.querySelector('.big > :is(img, .media)') || root.querySelector('.big'), values: side?.querySelector('.model') };
  }
  named(item: Earlier) { return this.#at.earlier().said(item); }
  short(file: string) { return fileStem(file); }
  uses(item: Earlier): Use[] { const earlier = this.#at.earlier(); return earlier.uses(item).map(use => ({ id: use, label: say('earlierTo.' + use), to: use === 'set' ? 'values' : 'picture', run: () => earlier.useThere(use, item) })); }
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
