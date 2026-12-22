// The LoRAs a card is made with on top of its model, each with its strength; "+" opens the picker Create uses.
import { css, html } from 'lit';
import type { Card, Lora } from '../../data/director-types.ts';
import { LoraPicker } from '../../parts/create/lora-picker.ts';
import type { LoraDetails } from '../../parts/create/lora-picker.ts';
import type { Desk } from './desk.ts';
import { fileStem } from './form.ts';
import { loraModel } from './making-engine.ts';
import { tr } from './words.ts';

const MOST = 8;
const same = (a: string, b: string) => a.replaceAll('\\', '/').toLowerCase() === b.replaceAll('\\', '/').toLowerCase();

export class LoraRow {
  static styles = css`
    .loras { gap: 6px; }
    .loras small { margin-right: 4px; color: var(--canvas-soft); font-size: var(--font-size-11); }
    .lora { display: inline-flex; align-items: center; gap: 6px; height: 32px; padding: 0 4px 0 11px; border-radius: var(--radius-pill); background: var(--canvas-accent-soft); }
    .lora b { max-width: 180px; font-weight: var(--weight-medium); }
    .lora input { width: 52px; height: 24px; padding: 0 2px; border: 0; border-radius: var(--radius-pill); background: var(--canvas-shade-low); font-size: var(--font-size-12); text-align: center; appearance: textfield; }
    .lora button { width: 24px; height: 24px; padding: 0; border: 0; border-radius: var(--radius-50pct); background: transparent; color: var(--canvas-soft); font-size: var(--font-size-16); line-height: 1; cursor: pointer; }
    .lora button:hover { background: var(--canvas-shade-low); color: var(--canvas-ink); }
    .loras > [data-find-lora] { height: 32px; padding: 0 13px; border: 1px dashed var(--canvas-line); border-radius: var(--radius-pill); background: transparent; color: var(--canvas-soft); cursor: pointer; }
    .loras > [data-find-lora]:hover { border-color: var(--canvas-accent); color: var(--canvas-accent); }
  `;
  readonly #picker: LoraPicker;
  /** This computer's LoRA files for the kind of card, once read. */
  #videoFiles: string[] = [];
  readonly #changed: () => void;
  constructor(changed: () => void) { this.#changed = changed; this.#picker = new LoraPicker(changed); }
  close() { this.#picker.reset(); }

  /** What the picker asks: a model known only by its family is named by us, so the family's LoRAs still come first. */
  #source(desk: Desk, card: Card) {
    const { name, base, files } = loraModel(desk, card), source = desk.boards.loraSource(() => files, () => card, tr('error'));
    return { ...source, baseModel: async () => files.length ? source.baseModel() : { displayName: name, base } as LoraDetails };
  }
  #add(desk: Desk, card: Card) {
    return (name: string) => {
      const loras = card.loras || [];
      if (loras.some(row => same(row.name, name))) return true;
      if (loras.length >= MOST) { desk.toast(tr('loraLimit'), { kind: 'error' }); return false; }
      desk.setLoras(card, [...loras, { name, strength: 1 }]);
      return true;
    };
  }
  #weigh(desk: Desk, row: Lora) {
    return (event: Event) => { const field = event.target as HTMLInputElement, value = Number(field.value); if (field.value !== '' && Number.isFinite(value)) row.strength = Math.round(Math.min(4, Math.max(-4, value)) * 100) / 100; field.value = String(row.strength); desk.boards.touch(); };
  }
  #readFiles(desk: Desk) { desk.go(desk.boards.videoLoras().then(files => { this.#videoFiles = files; this.#changed(); })); }
  view(desk: Desk, card: Card) {
    const loras = card.loras || [], video = card.kind === 'video';
    return html`<div class="row loras" @click=${(event: Event) => { if (video && (event.target as Element).closest('[data-find-lora]')) this.#readFiles(desk); }}><small>LoRA</small>
      ${loras.map((row, index) => html`<span class="lora" title=${row.name}><b class="cut">${fileStem(row.name)}</b>
        <input type="number" step=".05" min="-4" max="4" .value=${String(row.strength)} aria-label=${tr('loraWeight', { name: fileStem(row.name) })} @change=${this.#weigh(desk, row)}>
        <button type="button" title=${tr('loraRemove', { name: fileStem(row.name) })} aria-label=${tr('loraRemove', { name: fileStem(row.name) })} @click=${() => desk.setLoras(card, loras.filter((_, at) => at !== index))}>×</button></span>`)}
      ${loras.length < MOST ? this.#picker.view(this.#source(desk, card), video ? this.#videoFiles : desk.boards.imageLoras, this.#add(desk, card), tr('loraAdd')) : ''}
      ${loras.length ? '' : html`<span class="note">${tr(video && card.videoModel ? 'lorasOwnModel' : 'lorasNone')}</span>`}</div>`;
  }
}
