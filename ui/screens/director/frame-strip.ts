// Taking a frame or a piece out of a video card: a strip under the card turns the card's own video frame by frame. A frame taken becomes
// a picture card beside it at the video's full size; a marked piece becomes a video card.
import { css, html } from 'lit';
import type { Size } from '../../data/director-types.ts';
import { base } from '../../parts/base.ts';
import type { CanvasCard } from './card.ts';
import { deskStyles, Floating, panelStyles } from './part.ts';
import type { Point } from './surface.ts';
import { tr } from './words.ts';

const GAP = 12, NARROW = 360, WIDEST = 520, SHORTEST = .2, EVENTS = ['seeked', 'loadedmetadata', 'timeupdate'];
const rate = (value?: number) => value && value >= 1 && value <= 120 ? value : 0;

export class CanvasFrameStrip extends Floating {
  static styles = [base, deskStyles, panelStyles, css`
    :host { z-index: var(--layer-canvas-tool); display: flex; flex-direction: column; gap: 10px; padding: 12px 14px 13px; border-radius: var(--radius-16); animation: rise .32s var(--ease-out); }
    header { display: flex; align-items: baseline; gap: 10px; }
    header b { font-weight: var(--weight-bold); }
    header span { flex: 1; }
    span { color: var(--canvas-soft); font-size: var(--font-size-12); font-variant-numeric: tabular-nums; }
    header .btn { width: 24px; height: 24px; margin: -4px -4px 0 0; padding: 0; color: var(--canvas-soft); font-size: var(--font-size-16); }
    .track { display: flex; align-items: center; gap: 8px; }
    .step { flex: none; width: 30px; height: 30px; padding: 0; border: 0; border-radius: var(--radius-10); background: var(--canvas-hover); font-size: var(--font-size-16); line-height: 1; cursor: pointer; transition: background-color var(--duration-fast), color var(--duration-fast); }
    .step:hover { background: var(--canvas-accent-soft); color: var(--canvas-accent); }
    input { flex: 1; min-width: 0; height: 22px; margin: 0; background: transparent; appearance: none; cursor: pointer; }
    input::-webkit-slider-runnable-track { height: 4px; border-radius: var(--radius-4); background: linear-gradient(90deg, var(--canvas-accent) var(--at), var(--canvas-line) var(--at)); }
    input::-webkit-slider-thumb { width: 14px; height: 14px; margin-top: -5px; appearance: none; border-radius: var(--radius-50pct); background: var(--canvas-ink); box-shadow: var(--shadow-canvas-thumb); transition: transform var(--duration-fast); }
    input:hover::-webkit-slider-thumb, input:focus-visible::-webkit-slider-thumb { transform: scale(1.18); }
    input:focus-visible { outline: none; }
    .take { display: flex; gap: 8px; }
    .take .btn { flex: 1 1 0; min-width: 0; }
    .piece { display: flex; align-items: center; gap: 6px; padding-top: 9px; border-top: 1px solid var(--canvas-line); }
    .piece .btn { height: 28px; padding: 0 9px; font-size: var(--font-size-12); }
    .piece .cut { flex: 1; text-align: center; }
    @keyframes rise { from { opacity: 0; transform: translateY(-6px); } }
    :host-context([data-motion=reduced]) { animation: none; }
  `];
  #video: HTMLVideoElement | null = null;
  #roomed = false;
  protected get live() { return !!this.desk.strip; }
  get #strip() { return this.desk.strip!; }
  /** Read from the file; until that answer comes, a made video's frames over its length, else 24. */
  get #fps() {
    const frames = this.desk.view.result(this.desk.view.card(this.#strip.id))?.engine?.frames, made = frames && this.#video?.duration ? Math.round(frames / this.#video.duration) : 0;
    return rate(this.#strip.fps) || (made >= 8 && made <= 120 ? made : 24);
  }
  get #total() { return Math.max(1, Math.round((this.#video?.duration || 0) * this.#fps)); }
  /** A frame is shown from its own moment to the next one's: the one counted is the one on screen, and the one taken out. */
  get #at() { return Math.min(this.#total - 1, Math.max(0, Math.floor((this.#video?.currentTime || 0) * this.#fps + 1e-6))); }
  get #ready() { return Number.isFinite(this.#video?.duration); }

  connectedCallback() {
    super.connectedCallback();
    const { id } = this.#strip;
    void this.desk.boards.clipFacts([id]).then(facts => { const { strip } = this.desk; if (strip?.id === id && rate(facts[id]?.fps)) { strip.fps = facts[id].fps; this.requestUpdate(); } }, () => { /* the guess stays */ });
  }
  disconnectedCallback() { super.disconnectedCallback(); this.#let(); }
  #let() { const video = this.#video; if (!video) return; video.loop = true; for (const type of EVENTS) video.removeEventListener(type, this.#seen); this.#video = null; }
  #seen = () => { if (this.desk.strip) { this.#strip.frame = this.#at; this.requestUpdate(); } };
  /** The card's own video is held still and follows the strip; the card may have drawn another one since. */
  #hold() {
    const video = (this.getRootNode() as ShadowRoot).querySelector<CanvasCard>(`awiw-canvas-card[data-id="${this.#strip.id}"]`)?.video || null;
    if (video === this.#video) return;
    this.#let(); this.#video = video;
    if (!video) return;
    video.pause(); video.loop = false;
    const go = () => this.#to(this.#strip.frame ?? this.#total - 1);
    if (this.#ready) go(); else video.addEventListener('loadedmetadata', go, { once: true });
    for (const type of EVENTS) video.addEventListener(type, this.#seen);
    this.requestUpdate();
  }
  #to(frame: number) { const video = this.#video; if (!video || !this.#ready) return; video.pause(); video.currentTime = (Math.max(0, Math.min(this.#total - 1, frame)) + .5) / this.#fps; }
  protected updated() {
    this.#hold(); super.updated();
    if (!this.#roomed && this.offsetHeight) { this.#roomed = true; this.desk.surface.makeRoom(this.#strip.id, GAP + this.offsetHeight + GAP); }
  }
  protected spot([width]: Size): Point | null {
    const { surface } = this.desk, [box] = surface.boxes([this.#strip.id]).values();
    if (!box) return null;
    this.style.width = Math.round(Math.max(NARROW, Math.min(WIDEST, box.w * surface.view.k))) + 'px';
    const [x, y] = surface.toScreen(box.x + box.w / 2, box.y + box.h);
    return [x - width / 2, y + GAP];
  }
  #close() { this.desk.strip = null; this.desk.paint(); }
  /** True when the key was the strip's. */
  key(event: KeyboardEvent) {
    const by = { ',': -1, '.': 1 }[event.key];
    if (event.key === 'Escape') this.#close(); else if (by) this.#to(this.#at + by); else return false;
    event.preventDefault();
    return true;
  }

  async #take(last: boolean) {
    const { desk } = this, { id } = this.#strip, at = this.#at / this.#fps;
    this.#video?.pause();
    await desk.boards.apply([{ op: 'frame', id, at: last ? 'last' : at }]);
    desk.toast(last ? tr('vwLastDone') : tr('vwFrameDone', { at: at.toFixed(2) }));
  }
  #mark(end: 'from' | 'to') { this.#video?.pause(); this.#strip[end] = Math.round(this.#at / this.#fps * 100) / 100; this.requestUpdate(); }
  async #clip() {
    const { desk } = this, strip = this.#strip, { id, from = 0, to = 0 } = strip;
    await desk.boards.apply([{ op: 'clip', id, from, to }]);
    delete strip.from; delete strip.to; this.requestUpdate();
    desk.toast(tr('vwClipDone', { from: from.toFixed(2), to: to.toFixed(2) }));
  }
  render() {
    const { desk } = this, { from, to } = this.#strip, at = this.#at, total = this.#total, off = !this.#ready, sec = (value?: number) => value === undefined ? '—' : value.toFixed(2) + tr('vwSec');
    const step = (mark: string, label: string, by: number) => html`<button type="button" class="step" aria-label=${tr(label)} title=${tr('vwStepHint')} @click=${() => this.#to(this.#at + by)}>${mark}</button>`;
    return html`<header><b>${tr('grabTitle')}</b><span>${off ? '' : tr('vwAt', { t: (at / this.#fps).toFixed(2), n: at + 1, of: total })}</span><button type="button" class="btn plain" aria-label=${tr('grabClose')} title=${tr('grabClose')} @click=${() => this.#close()}>×</button></header>
      <div class="track">${step('‹', 'vwPrevFrame', -1)}<input type="range" min="0" max=${total - 1} step="1" .value=${String(off ? total - 1 : at)} style="--at:${!off && total > 1 ? at / (total - 1) * 100 : 100}%" aria-label=${tr('grabTitle')} @input=${(event: Event) => this.#to(Number((event.target as HTMLInputElement).value))}>${step('›', 'vwNextFrame', 1)}</div>
      <div class="take"><button type="button" class="btn lead" ?disabled=${off} title=${tr('vwFrameHint')} @click=${() => desk.go(this.#take(false))}>${tr('grabThis')}</button><button type="button" class="btn" ?disabled=${off} title=${tr('vwLastHint')} @click=${() => desk.go(this.#take(true))}>${tr('grabLast')}</button></div>
      <div class="piece"><span>${tr('grabPiece')}</span><button type="button" class="btn" ?disabled=${off} @click=${() => this.#mark('from')}>${tr('vwIn')}</button><button type="button" class="btn" ?disabled=${off} @click=${() => this.#mark('to')}>${tr('vwOut')}</button>
        <span class="cut">${tr('vwSpan', { from: sec(from), to: sec(to) })}</span><button type="button" class="btn" ?disabled=${from === undefined || to === undefined || to - from < SHORTEST} title=${tr('vwClipHint')} @click=${() => desk.go(this.#clip())}>${tr('grabClip')}</button></div>`;
  }
}
customElements.define('awiw-canvas-frame-strip', CanvasFrameStrip);
