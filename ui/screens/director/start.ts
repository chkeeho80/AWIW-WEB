// How an empty canvas begins: the one line most people start with, said to the AI, with the presets under it — or, the other way in,
// an empty board that says where to double-click. The way chosen last is remembered for each board.
import { css, html } from 'lit';
import { base } from '../../parts/base.ts';
import { ICON } from './icons.ts';
import { DeskPart, deskStyles } from './part.ts';
import { PRESETS } from './talk.ts';
import { tr } from './words.ts';

const KEY = 'awiw.canvas.addMode', KEPT = 200;

class CanvasStart extends DeskPart {
  static styles = [base, deskStyles, css`
    :host { position: absolute; z-index: var(--layer-canvas-3); inset: 0; display: grid; place-items: center; pointer-events: none; }
    .in { position: relative; display: flex; flex-direction: column; align-items: center; text-align: center; animation: in .6s var(--ease-out) both; }
    .ai { width: min(680px, calc(100% - 64px)); margin-top: -4vh; pointer-events: auto; }
    .glow { position: absolute; left: 50%; top: 46%; width: 150%; height: 260px; transform: translate(-50%, -50%); background: radial-gradient(closest-side, color-mix(in srgb, var(--canvas-accent) 13%, transparent), transparent); pointer-events: none; animation: breathe 7s ease-in-out infinite; }
    h2 { margin: 0 0 10px; font-size: var(--font-size-canvas-title); font-weight: var(--weight-bold); letter-spacing: -.02em; }
    .lead { margin-bottom: 26px; color: var(--canvas-soft); font-size: var(--font-size-canvas-lead); }
    .field { display: flex; align-items: flex-end; gap: 12px; width: 100%; padding: 18px 12px 12px 20px; border: 1px solid var(--canvas-line); border-radius: var(--radius-18); background: color-mix(in srgb, var(--canvas-panel) 88%, transparent); box-shadow: var(--shadow-canvas-panel); transition: border-color .25s, transform .25s; }
    .field:focus-within { border-color: color-mix(in srgb, var(--canvas-accent) 55%, transparent); transform: translateY(-2px); }
    .field > svg { align-self: flex-start; width: 20px; height: 20px; margin-top: 3px; color: var(--canvas-accent); }
    textarea { flex: 1; min-width: 0; min-height: 56px; max-height: 180px; margin-bottom: 4px; padding: 0; border: 0; outline: none; resize: none; background: transparent; font-size: var(--font-size-canvas-lead); line-height: 1.55; field-sizing: content; }
    textarea::placeholder { color: var(--canvas-soft); opacity: .7; }
    .go { display: grid; place-items: center; flex: none; width: 42px; height: 42px; padding: 0; border: 0; border-radius: var(--radius-14); background: var(--canvas-accent); color: var(--canvas-on-accent); cursor: pointer; transition: transform .18s; }
    .go:hover { transform: translateY(-1px); }
    .go svg { width: 18px; height: 18px; stroke-width: 2; }
    .presets { justify-content: center; margin-top: 18px; color: var(--canvas-soft); }
    .presets button { display: inline-flex; align-items: center; gap: 7px; height: 34px; padding: 0 14px; border: 0; border-radius: var(--radius-pill); background: color-mix(in srgb, var(--canvas-ink) 6%, transparent); color: var(--canvas-ink); font-weight: var(--weight-bold); cursor: pointer; transition: background .18s, transform .18s; }
    .presets button:hover { background: color-mix(in srgb, var(--canvas-accent) 18%, transparent); transform: translateY(-1px); }
    .presets svg { color: var(--canvas-accent); }
    .other { display: inline-flex; align-items: center; gap: 8px; margin-top: 44px; padding: 10px 16px; border: 0; border-radius: var(--radius-12); background: transparent; color: var(--canvas-soft); font-size: var(--font-size-14); cursor: pointer; pointer-events: auto; transition: background .2s; }
    .other b { color: var(--canvas-ink); font-weight: var(--weight-bold); }
    .other:hover { background: color-mix(in srgb, var(--canvas-ink) 6%, transparent); }
    .ring { position: relative; width: 64px; height: 64px; margin-bottom: 22px; }
    .ring::before { content: ''; position: absolute; inset: 24px; border-radius: var(--radius-50pct); background: var(--canvas-accent); box-shadow: var(--shadow-canvas-glow); }
    .ring i { position: absolute; inset: 0; border: 1.5px solid var(--canvas-accent); border-radius: var(--radius-50pct); opacity: 0; animation: tap 2.4s cubic-bezier(.2, .7, .3, 1) infinite; }
    .ring i + i { animation-delay: .28s; }
    .hand p { margin-bottom: 8px; font-size: var(--font-size-canvas-hand); font-weight: var(--weight-bold); }
    .hand small { color: var(--canvas-soft); font-size: var(--font-size-13); }
    .hand .other { margin-top: 30px; }
    @keyframes in { from { opacity: 0; transform: translateY(16px) scale(.985); } }
    @keyframes breathe { 0%, 100% { opacity: .75; } 50% { opacity: 1; transform: translate(-50%, -50%) scale(1.06); } }
    @keyframes tap { 0% { opacity: 0; transform: scale(.35); } 15% { opacity: .9; } 70%, 100% { opacity: 0; transform: scale(1); } }
    :host-context([data-motion=reduced]) * { animation: none; transition: none; }
  `];
  #kept(): Record<string, string> { try { return JSON.parse(this.desk.storage?.getItem(KEY) || '{}') || {}; } catch { return {}; } }
  #choose(way: 'ai' | 'direct') {
    const { board, storage } = this.desk, { [board!.id]: _, ...others } = this.#kept(), rows = [...Object.entries(others), [board!.id, way]].slice(-KEPT);
    try { storage?.setItem(KEY, JSON.stringify(Object.fromEntries(rows))); } catch { /* not kept */ }
    this.requestUpdate();
  }
  protected updated() { const field = this.renderRoot.querySelector('textarea'); if (field && !this.#focused) { this.#focused = true; requestAnimationFrame(() => field.focus({ preventScroll: true })); } else if (!field) this.#focused = false; }
  #focused = false;
  #send = () => {
    const field = this.renderRoot.querySelector('textarea')!, { desk } = this;
    if (field.value.trim()) desk.go(desk.talk.askNow(field.value, desk.surface.centre())); else field.focus();
  };
  #keys = (event: KeyboardEvent) => { if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && event.keyCode !== 229) { event.preventDefault(); this.#send(); } };
  render() {
    const { board, talk } = this.desk;
    if (this.#kept()[board!.id] === 'direct') return html`<div class="in hand"><span class="ring" aria-hidden="true"><i></i><i></i></span><p>${tr('startHand')}</p><small>${tr('startHandMore')}</small>
      <button type="button" class="other" @click=${() => this.#choose('ai')}>${ICON.ai}<b>${tr('startBackAi')}</b></button></div>`;
    return html`<div class="in ai"><span class="glow"></span><h2>${tr('startTitle')}</h2><p class="lead">${tr('startText')}</p>
      <div class="field">${ICON.ai}<textarea rows="2" maxlength="4000" placeholder=${tr('startPlaceholder')} @keydown=${this.#keys}></textarea><button type="button" class="go" aria-label=${tr('startSend')} @click=${this.#send}>${ICON.run}</button></div>
      <div class="row presets"><span>${tr('startPresets')}</span>${Object.keys(PRESETS).map(id => html`<button type="button" title=${tr('presetShort_' + id)} @click=${() => talk.open([], [0, 0], id)}>${ICON.video}${tr('presetTitle_' + id)}</button>`)}</div>
      <button type="button" class="other" @click=${() => this.#choose('direct')}><span>${tr('startOr')}</span>${ICON.pen}<b>${tr('startDirect')}</b></button></div>`;
  }
}
customElements.define('awiw-canvas-start', CanvasStart);
