// The canvas's own small sound player: play, a bar to go back and forth in, and the time. (The browser's own bar kept the
// release of a press, and the card then followed the mouse.)
import { css, html, LitElement } from 'lit';
import { base } from '../../parts/base.ts';
import { ICON } from './icons.ts';
import { deskStyles } from './part.ts';
import { clock } from './rules.ts';
import { tr } from './words.ts';

/** Only one plays at a time. */
let last: HTMLAudioElement | null = null;

export class CanvasPlayer extends LitElement {
  static properties = { url: {}, label: {} };
  declare url: string;
  declare label: string;
  static styles = [base, deskStyles, css`
    :host { display: flex; align-items: center; gap: 8px; min-width: 0; padding: 6px 8px; border-radius: var(--radius-10); background: color-mix(in srgb, var(--canvas-ink) 6%, transparent); }
    span { flex: none; color: var(--canvas-soft); font-size: var(--font-size-11); font-variant-numeric: tabular-nums; }
    button { display: grid; place-items: center; flex: none; width: 26px; height: 26px; padding: 0; border: 0; border-radius: var(--radius-50pct); background: var(--canvas-accent); color: var(--canvas-on-accent); cursor: pointer; }
    svg { width: 11px; height: 11px; }
    .bar { position: relative; flex: 1; min-width: 30px; height: 18px; cursor: pointer; touch-action: none; }
    .bar::before, i { content: ""; position: absolute; left: 0; top: 7px; height: 4px; border-radius: var(--radius-2); }
    .bar::before { right: 0; background: color-mix(in srgb, var(--canvas-ink) 16%, transparent); }
    i { background: var(--canvas-accent); }
    i::after { content: ""; position: absolute; right: -5px; top: -3px; width: 10px; height: 10px; border-radius: var(--radius-50pct); background: var(--canvas-white); opacity: 0; transition: opacity var(--duration-fast); }
    :host(:hover) i::after { opacity: 1; }
  `];
  get #audio() { return this.renderRoot.querySelector('audio')!; }
  disconnectedCallback() { super.disconnectedCallback(); this.renderRoot.querySelector('audio')?.pause(); }
  #again = () => this.requestUpdate();
  #toggle() {
    const audio = this.#audio;
    if (!audio.paused) return audio.pause();
    if (last !== audio) last?.pause();
    last = audio;
    void audio.play().catch(() => {});
  }
  #seek(event: PointerEvent) {
    const bar = event.currentTarget as HTMLElement, audio = this.#audio;
    if (event.type === 'pointerdown') { event.preventDefault(); event.stopPropagation(); bar.setPointerCapture(event.pointerId); } else if (!bar.hasPointerCapture(event.pointerId)) return;
    if (!Number.isFinite(audio.duration)) return;
    const { left, width } = bar.getBoundingClientRect();
    audio.currentTime = Math.max(0, Math.min(1, (event.clientX - left) / Math.max(1, width))) * audio.duration;
    this.#again();
  }
  render() {
    const audio = this.renderRoot.querySelector?.('audio'), length = audio && Number.isFinite(audio.duration) ? audio.duration : 0, at = audio?.currentTime || 0, on = Boolean(audio && !audio.paused);
    return html`${this.label ? html`<span>${this.label}</span>` : ''}
      <button type="button" aria-label=${tr('play')} title=${tr('play')} @click=${this.#toggle}>${on ? ICON.pause : ICON.play}</button>
      <div class="bar" @pointerdown=${this.#seek} @pointermove=${this.#seek}><i style="width:${length ? at / length * 100 : 0}%"></i></div>
      <span>${at || on ? `${clock(at)} / ` : ''}${clock(length)}</span>
      <audio src=${this.url} preload="metadata" @loadedmetadata=${this.#again} @timeupdate=${this.#again} @play=${this.#again} @pause=${this.#again} @ended=${this.#again}></audio>`;
  }
}
customElements.define('awiw-canvas-player', CanvasPlayer);
declare global { interface HTMLElementTagNameMap { 'awiw-canvas-player': CanvasPlayer } }
