// How an empty canvas begins: the one line most people start with, said to the AI, with the presets under it (a short is asked for in
// the same line, and its cuts are then shown before anything is made: short.ts) — or, the other way in,
// an empty board that says where to double-click. The way chosen last is remembered for each board.
import { css, html } from 'lit';
import { base } from '../../parts/base.ts';
import { ICON } from './icons.ts';
import { DeskPart, deskStyles } from './part.ts';
import { SHORT_LENGTHS } from '../../../shared/canvas-short.js';
import { MV_RATIOS } from '../../../shared/canvas-mv.js';
import { sung } from './mv-rules.ts';
import { words } from './short.ts';
import './film-parts.ts';
import { tr } from './words.ts';

const KEY = 'awiw.canvas.addMode', KEPT = 200;

class CanvasStart extends DeskPart {
  static properties = { asked: { state: true }, seconds: { state: true }, ratio: { state: true } };
  /** What is asked for: a short, a music video, or anything. */
  declare asked: '' | 'shorts' | 'mv';
  declare seconds: number;
  declare ratio: string;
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
    .presets button[aria-pressed=true] { background: var(--canvas-accent); color: var(--canvas-on-accent); } .presets button[aria-pressed=true] svg { color: inherit; }
    .lengths { display: flex; gap: 6px; animation: in .4s var(--ease-out) both; } .lengths::before { content: ''; width: 1px; margin: 6px 6px; background: var(--canvas-line); }
    .bad { margin-top: 14px; color: var(--canvas-bad); font-size: var(--font-size-14); }
    .go.words { width: auto; padding: 0 18px; font-size: var(--font-size-14); font-weight: var(--weight-bold); }
    awiw-film-ai { margin-top: 14px; }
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
  constructor() { super(); this.asked = ''; this.seconds = SHORT_LENGTHS[0]; this.ratio = MV_RATIOS[0]; }
  /** The last one asked for here that did not come to be: its words stand in the line again. */
  get #failed() { const last = this.desk.boards.asks.items.at(-1); return ['shorts', 'mv'].includes(last?.preset || '') && ['failed', 'stopped'].includes(last!.status) ? last : undefined; }
  protected firstUpdated() { const failed = this.#failed; if (this.desk.film || failed) this.asked = (failed?.preset as 'shorts' | 'mv') || 'shorts'; if (failed) this.renderRoot.querySelector('textarea')!.value = failed.text; }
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
    if (!field.value.trim()) field.focus(); else desk.go(this.asked ? desk.talk.startShort(field.value.trim(), this.asked, this.asked === 'mv' ? { ratio: this.ratio } : { seconds: this.seconds, ratio: '9:16' }) : desk.talk.askNow(field.value, desk.surface.centre()));
  };
  #keys = (event: KeyboardEvent) => { if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && event.keyCode !== 229) { event.preventDefault(); this.#send(); } };
  #ask(what: 'shorts' | 'mv') { this.asked = this.asked === what ? '' : what; this.renderRoot.querySelector('textarea')!.focus(); }
  /** Cut to a song the person has: what stands in the line tells what is seen. */
  #ownSong = () => { const { desk } = this, text = this.renderRoot.querySelector('textarea')!.value.trim(), { ratio } = this; desk.bringOne('audio', card => desk.takeSong(card, { ...(text ? { text } : {}), ratio })); };
  render() {
    const { asked } = this, short = asked === 'shorts', say = asked === 'mv' ? sung : words, { board, talk } = this.desk, failed = asked && this.#failed;
    if (this.#kept()[board!.id] === 'direct') return html`<div class="in hand"><span class="ring" aria-hidden="true"><i></i><i></i></span><p>${tr('startHand')}</p><small>${tr('startHandMore')}</small>
      <button type="button" class="other" @click=${() => this.#choose('ai')}>${ICON.ai}<b>${tr('startBackAi')}</b></button></div>`;
    return html`<div class="in ai"><span class="glow"></span><h2>${asked ? say('askTitle') : tr('startTitle')}</h2><p class="lead">${asked ? say('askText') : tr('startText')}</p>
      <div class="field">${ICON.ai}<textarea rows="2" maxlength="4000" placeholder=${asked ? say('askHint') : tr('startPlaceholder')} @keydown=${this.#keys}></textarea><button type="button" class="go ${asked ? 'words' : ''}" aria-label=${asked ? say('askGo') : tr('startSend')} @click=${this.#send}>${asked ? say('askGo') : ICON.run}</button></div>
      <div class="row presets"><span>${tr('startPresets')}</span><button type="button" aria-pressed=${short} title=${tr('presetShort_shorts')} @click=${() => this.#ask('shorts')}>${ICON.video}${tr('presetTitle_shorts')}</button>${short ? '' : html`<button type="button" aria-pressed=${asked === 'mv'} title=${sung('hint')} @click=${() => this.#ask('mv')}>${ICON.song}${sung('title')}</button>`}${short ? html`<span class="lengths">${SHORT_LENGTHS.map(n => html`<button type="button" aria-pressed=${n === this.seconds} @click=${() => { this.seconds = n; }}>${words('long', { n })}</button>`)}</span>`
        : asked ? html`<span class="lengths">${MV_RATIOS.map((ratio, at) => html`<button type="button" aria-pressed=${ratio === this.ratio} @click=${() => { this.ratio = ratio; }}>${sung(at ? 'tall' : 'wide')}</button>`)}<button type="button" @click=${this.#ownSong}>${sung('ownSong')}</button></span>`
        : html`<button type="button" title=${tr('presetShort_drama')} @click=${() => talk.open([], [0, 0], 'drama')}>${ICON.video}${tr('presetTitle_drama')}</button>`}</div>
      ${asked ? html`<awiw-film-ai below .desk=${this.desk}></awiw-film-ai>` : ''}${failed && failed.error ? html`<p class="bad">${failed.error}</p>` : ''}
      <button type="button" class="other" @click=${() => this.#choose('direct')}><span>${tr('startOr')}</span>${ICON.pen}<b>${tr('startDirect')}</b></button></div>`;
  }
}
customElements.define('awiw-canvas-start', CanvasStart);
