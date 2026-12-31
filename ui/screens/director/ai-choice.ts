// Which AI does what is asked for on an empty canvas: said in small words under the line, changed in place.
import { css, html } from 'lit';
import { aiName } from '../../data/director-ai.ts';
import { base } from '../../parts/base.ts';
import { DeskPart } from './part.ts';

class AiChoice extends DeskPart {
  static properties = { open: { state: true }, from: { state: true } };
  declare open: boolean;
  declare from: string;
  static styles = [base, css`
    :host { position: relative; display: block; color: var(--canvas-soft); font-size: var(--font-size-14); }
    button { padding: 0; border: 0; background: none; color: inherit; font: inherit; cursor: pointer; transition: color var(--duration-fast); }
    .now { padding: 4px 0; } .now::after { content: ' ▾'; opacity: .6; } .now:hover { color: var(--canvas-ink); }
    .list { position: absolute; z-index: var(--layer-canvas-top); left: -14px; top: calc(100% + 6px); min-width: 260px; max-height: 320px; padding: 8px; overflow: hidden auto; scrollbar-width: thin; scrollbar-color: var(--canvas-line) transparent; border-radius: var(--radius-16); background: var(--canvas-panel); box-shadow: var(--shadow-canvas-panel); }
    @container style(--motion:full) { .list { animation: rise .3s var(--ease-out) both; } }
    p { display: flex; gap: 4px; margin: 0; padding-bottom: 6px; }
    .list button { display: block; width: 100%; padding: 9px 14px; border-radius: var(--radius-10); font-size: var(--font-size-15); text-align: left; }
    .list button:hover, .list p .on { background: var(--canvas-hover); color: var(--canvas-ink); } .list .on { color: var(--canvas-accent); }
    .list p button { width: auto; padding: 7px 12px; border-radius: var(--radius-pill); font-size: var(--font-size-14); }
    @keyframes rise { from { transform: translateY(18px); opacity: 0; } }
    :host-context([data-motion=reduced]), :host-context([data-motion=reduced]) * { animation: none; transition: none; }
  `];
  constructor() { super(); this.open = false; this.from = ''; }
  connectedCallback() { super.connectedCallback(); void this.desk.ai.load().then(() => this.requestUpdate()); window.addEventListener('pointerdown', this.#away); }
  disconnectedCallback() { super.disconnectedCallback(); window.removeEventListener('pointerdown', this.#away); }
  #away = (event: Event) => { if (!event.composedPath().includes(this)) this.open = false; };
  #choose(provider: string, model: string) { const { ai } = this.desk; ai.choose('provider', provider); ai.choose('model', model); this.open = false; this.desk.paint(); }
  render() {
    const { ai } = this.desk, { provider, model } = ai, from = ai.providers?.find(row => row.id === (this.from || provider?.id));
    if (!provider || !model || !from) return '';
    return html`<button type="button" class="now" aria-expanded=${this.open} @click=${() => { this.from = ''; this.open = !this.open; }}>${aiName(provider.id)} · ${model.name}</button>
      ${this.open ? html`<div class="list"><p>${ai.providers!.map(row => html`<button type="button" class=${row === from ? 'on' : ''} @click=${() => { this.from = row.id; }}>${aiName(row.id)}</button>`)}</p>
        ${from.models.map(row => html`<button type="button" class=${row === model ? 'on' : ''} @click=${() => this.#choose(from.id, row.id)}>${row.name}</button>`)}</div>` : ''}`;
  }
}
customElements.define('awiw-canvas-ai-choice', AiChoice);
