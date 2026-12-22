// What the pointer rests on, shown large beside it (a video plays, silent); gone when the pointer leaves.
import { css, html } from 'lit';
import { base } from '../../parts/base.ts';
import { readUiScale } from '../../../shared/ui-rect.js';
import { DeskPart, deskStyles } from './part.ts';

const WIDE = 560, GAP = 8, LABEL = 40;

class CanvasPeek extends DeskPart {
  static styles = [base, deskStyles, css`
    :host { position: fixed; z-index: var(--layer-canvas-peek); width: ${WIDE}px; overflow: hidden; border-radius: var(--radius-10); background: var(--canvas-black); box-shadow: var(--shadow-canvas-panel); pointer-events: none; }
    img, video { display: block; width: 100%; }
    span { display: block; padding: 6px 10px; background: var(--canvas-stage); color: var(--canvas-stage-ink); font-size: var(--font-size-12); }
  `];
  #leaveMoves?: () => void;
  connectedCallback() { super.connectedCallback(); this.#leaveMoves = this.desk.followMoves(() => this.requestUpdate()); }
  disconnectedCallback() { super.disconnectedCallback(); this.#leaveMoves?.(); }
  protected willUpdate() {
    const { peek } = this.desk;
    this.hidden = !peek;
    if (!peek) return;
    // (The whole app may be zoomed: what was measured is zoomed, what is placed is not.)
    const scale = readUiScale(window), { near } = peek, tall = Math.round(WIDE * peek.ratio) + LABEL, above = near.top / scale - tall;
    this.style.left = Math.max(GAP, Math.min(innerWidth / scale - WIDE - GAP, (near.left + near.width / 2) / scale - WIDE / 2)) + 'px';
    this.style.top = (above > GAP ? above : near.bottom / scale + GAP) + 'px';
  }
  render() {
    const { peek } = this.desk;
    return peek ? html`${peek.shown.kind === 'video' ? html`<video src=${peek.shown.url} autoplay loop playsinline .muted=${true}></video>` : html`<img src=${peek.shown.url} alt="" draggable="false">`}<span class="cut">${peek.label}</span>` : '';
  }
}
customElements.define('awiw-canvas-peek', CanvasPeek);
