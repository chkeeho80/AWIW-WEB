// What the film's pages share: their buttons and the line to write in, the name of the AI that works on the film, and running clocks.
import { css, html } from 'lit';
import { aiName } from '../../data/director-ai.ts';
import { base } from '../../parts/base.ts';
import { DeskPart } from './part.ts';
import { tr } from './words.ts';

export const filmStyles = css`
  button { padding: 0; border: 0; background: none; color: inherit; font: inherit; cursor: pointer; }
  p, h2 { margin: 0; }
  b { font-weight: var(--weight-bold); }
  .pill { padding: 11px 20px; border-radius: var(--radius-pill); background: var(--film-field); font-size: var(--font-size-15); white-space: nowrap; backdrop-filter: blur(10px); transition: background var(--duration-fast), transform var(--duration-fast); }
  .pill:hover { background: var(--film-field-lit); transform: translateY(-1px); }
  .pill.go, .pill.go:hover { background: var(--film-ink); color: var(--film-on-ink); }
  .pills { display: flex; flex-wrap: wrap; gap: 9px; margin-top: 14px; }
  .quiet { color: var(--film-dim); transition: color var(--duration-fast); }
  button.quiet:hover { color: var(--film-ink); }
  .say { display: flex; align-items: center; height: 54px; padding: 0 8px 0 22px; border-radius: var(--radius-pill); background: var(--film-say); box-shadow: var(--shadow-film-say); }
  .say:focus-within { background: var(--film-say-lit); }
  .say input { flex: 1; min-width: 0; padding: 0; border: 0; outline: none; background: none; color: inherit; font-size: var(--font-size-film-text); }
  .say input::placeholder { color: var(--film-dim); }
  .say button { flex: none; width: 38px; height: 38px; border-radius: var(--radius-50pct); background: var(--film-ink); color: var(--film-on-ink); font-size: var(--font-size-18); }
  .shine { background: linear-gradient(100deg, var(--film-dim) 30%, var(--film-ink) 50%, var(--film-dim) 70%) 0 0 / 220% 100%; background-clip: text; color: transparent; animation: shine 2.6s linear infinite; }
  time { display: inline-block; margin-left: 10px; color: var(--film-ink); font-variant-numeric: tabular-nums; }
  @keyframes shine { to { background-position: -220% 0; } }
  @keyframes rise { from { transform: translateY(18px); opacity: 0; } }
  :host-context([data-motion=reduced]), :host-context([data-motion=reduced]) * { animation: none; transition: none; }
`;

/** A line to write in. What is written goes on Enter or the arrow, and the line is empty again. */
export function sayLine(hint: string, send: (words: string) => void, limit = 1200) {
  const go = (event: Event) => { const field = (event.currentTarget as HTMLElement).closest('.say')!.querySelector('input')!, words = field.value.trim(); if (words) { field.value = ''; send(words); } };
  return html`<div class="say"><input maxlength=${limit} placeholder=${hint} @keydown=${(event: KeyboardEvent) => { if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); go(event); } }}><button type="button" aria-label=${tr('filmSend')} @click=${go}>↑</button></div>`;
}
/** How long ago something began. (Whoever shows one draws itself again each second.) */
export function since(when = '') { const seconds = Math.round((Date.now() - Date.parse(when)) / 1000); return seconds >= 0 ? html`<time>${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}</time>` : ''; }

/** A page of the film: drawn again each second while something is being made. */
export class FilmPage extends DeskPart {
  #second?: ReturnType<typeof setInterval>;
  connectedCallback() { super.connectedCallback(); this.#second = setInterval(() => { if (this.desk.board?.state?.active) this.requestUpdate(); }, 1000); }
  disconnectedCallback() { super.disconnectedCallback(); clearInterval(this.#second); }
  /** What is being done right now: making a cut (`cut`), a picture or the joining, or the AI thinking or looking. */
  protected get doing(): { text: string; since?: string; cut?: string } | null {
    const { desk } = this, active = desk.board!.state?.active, card = desk.view.card(active?.nodeId), ask = desk.boards.asks.running[0];
    if (active) return card?.kind === 'video' && card.mode !== 'join' ? { text: '', since: active.startedAt, cut: card.id } : { text: tr(card?.mode === 'join' ? 'filmDoJoin' : 'filmDoPicture', { t: card?.title || '' }), since: active.startedAt };
    return ask ? { text: tr(ask.status === 'looking' ? 'filmDoLooking' : ask.status === 'checking' ? 'filmChecking' : 'filmDoThinking') } : null;
  }
}

/** Which AI works on the film: said in small words, changed in place. */
class FilmAi extends DeskPart {
  static properties = { open: { state: true }, from: { state: true } };
  declare open: boolean;
  declare from: string;
  static styles = [base, filmStyles, css`
    :host { position: relative; display: block; margin-top: 12px; color: var(--film-dim); font-size: var(--font-size-14); }
    .now { padding: 4px 0; } .now::after { content: ' ▾'; opacity: .6; }
    .list { position: absolute; z-index: var(--layer-canvas-top); left: -14px; bottom: calc(100% + 6px); min-width: 260px; max-height: 320px; padding: 8px; overflow: auto; border-radius: var(--radius-16); background: var(--film-panel); box-shadow: var(--shadow-film-panel); backdrop-filter: blur(16px); animation: rise .3s var(--ease-out) both; }
    :host([below]) .list { top: calc(100% + 6px); bottom: auto; }
    p { display: flex; gap: 4px; padding-bottom: 6px; }
    .list button { display: block; width: 100%; padding: 9px 14px; border-radius: var(--radius-10); font-size: var(--font-size-15); text-align: left; }
    .list button:hover, .list p .on { background: var(--film-field); color: var(--film-ink); } .list .on { color: var(--film-amber); }
    .list p button { width: auto; padding: 7px 12px; border-radius: var(--radius-pill); font-size: var(--font-size-14); }
  `];
  constructor() { super(); this.open = false; this.from = ''; }
  connectedCallback() { super.connectedCallback(); void this.desk.ai.load().then(() => this.requestUpdate()); window.addEventListener('pointerdown', this.#away); }
  disconnectedCallback() { super.disconnectedCallback(); window.removeEventListener('pointerdown', this.#away); }
  #away = (event: Event) => { if (!event.composedPath().includes(this)) this.open = false; };
  #choose(provider: string, model: string) { const { ai } = this.desk; ai.choose('provider', provider); ai.choose('model', model); this.open = false; this.desk.paint(); }
  render() {
    const { ai } = this.desk, { provider, model } = ai, from = ai.providers?.find(row => row.id === (this.from || provider?.id));
    if (!provider || !model || !from) return '';
    return html`<button type="button" class="now quiet" aria-expanded=${this.open} @click=${() => { this.from = ''; this.open = !this.open; }}>${aiName(provider.id)} · ${model.name}</button>
      ${this.open ? html`<div class="list"><p>${ai.providers!.map(row => html`<button type="button" class=${row === from ? 'on' : ''} @click=${() => { this.from = row.id; }}>${aiName(row.id)}</button>`)}</p>
        ${from.models.map(row => html`<button type="button" class=${row === model ? 'on' : ''} @click=${() => this.#choose(from.id, row.id)}>${row.name}</button>`)}</div>` : ''}`;
  }
}
customElements.define('awiw-film-ai', FilmAi);
