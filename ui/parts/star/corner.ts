// Where the star stands: at the edge of the window, on every page, as long as an AI is connected for it to think with. It is dragged where it is wanted, pressed (or Alt+Shift+R) to be
// talked to, and leaves its place to friend.ts when it has something to say. Asked to be quiet it is small and dim, and still there.
import { css, html, LitElement } from 'lit';
import { koEn } from '../../../shared/i18n.js';
import { placeStar, starPlace, watchStarPlace } from '../../data/star-place.ts';
import type { StarPlace } from '../../data/star-place.ts';
import { followStar, starIsHere, watchStarPresence } from '../../data/star-presence.ts';
import { base } from '../base.ts';
import { starFriend } from './friend.ts';
import { whileIdle } from './idle.ts';
import { StarLight } from './light.ts';
import type { Taken } from './voice.ts';

/** Something has the whole window. */
const covered = () => Boolean(document.fullscreenElement || document.querySelector('[data-shadow-modal], [data-alone], dialog:modal'));

class StarCorner extends LitElement {
  #place: StarPlace = starPlace(); #out = false; #begun = false; #light?: StarLight; #life = new AbortController();
  #drag?: { id: number; x: number; y: number; moved?: true }; #dragged = false;

  connectedCallback() {
    super.connectedCallback(); const { signal } = this.#life = new AbortController();
    signal.addEventListener('abort', watchStarPlace(() => { if (!this.#drag) { this.#place = starPlace(); this.#stand(); } }));
    watchStarPresence(() => { if (!starIsHere()) void starFriend.aside(); this.#stand(); this.#begin(); }, signal); followStar(signal);
    window.addEventListener('awiw:star-out', event => { const { detail } = event as CustomEvent<{ taken?: Taken }>; if (!this.#out && !this.#drag && !this.#place.hidden && starIsHere() && !covered()) detail.taken = this.#leave(); }, { signal });
    window.addEventListener('awiw:star-quiet', event => { this.toggleAttribute('data-quiet', (event as CustomEvent<{ quiet: boolean }>).detail.quiet); }, { signal });
    window.addEventListener('awiw:call-companion', () => this.#summon(), { signal });
    window.addEventListener('awiw:languagechange', () => this.requestUpdate(), { signal });
    window.addEventListener('keydown', event => {
      if (!event.altKey || !event.shiftKey || event.ctrlKey || event.metaKey || event.code !== 'KeyR' || event.repeat || covered()) return;
      event.preventDefault(); event.stopImmediatePropagation(); this.#summon();
    }, { capture: true, signal });
    whileIdle(on => { if (this.#light) { this.#light.dreaming = on; this.#light.wake(); } window.dispatchEvent(new CustomEvent('awiw:star-dreaming', { detail: on })); }, signal);
    this.#stand();
  }
  disconnectedCallback() { super.disconnectedCallback(); this.#life.abort(); }
  firstUpdated() { this.#light = new StarLight(this.renderRoot.querySelector('canvas')!, this.#life.signal); this.#begin(); }
  /** Its friend wakes the first time it is here. */
  #begin() { if (!this.#light || this.#begun || !starIsHere()) return; this.#begun = true; void starFriend.start(); }

  #stand() { const { left, y, hidden } = this.#place; this.toggleAttribute('data-left', left); this.style.setProperty('--at', y * 100 + '%'); this.hidden = hidden || this.#out || !starIsHere(); if (!this.hidden) this.#light?.wake(); }
  #leave(): Taken {
    const from = this.renderRoot.querySelector('canvas')!.getBoundingClientRect(); this.#out = true; this.#stand();
    return { from, back: () => { this.#out = false; this.#stand(); } };
  }
  async #press() { if (covered() || !starIsHere()) return; if (starFriend.speaking) await starFriend.aside(); else if (!await starFriend.called(() => void starFriend.talk())) await starFriend.talk(); }
  /** Called from somewhere else: it is shown again as well. */
  #summon() { if (covered() || !starIsHere()) return; if (this.#place.hidden) placeStar({ hidden: false }); void this.#press(); }

  #down = (event: PointerEvent) => { if (!event.isPrimary || event.button) return; this.#drag = { id: event.pointerId, x: event.clientX, y: event.clientY }; (event.currentTarget as Element).setPointerCapture(event.pointerId); };
  #move = (event: PointerEvent) => {
    this.#light?.lean(event); const drag = this.#drag; if (event.pointerId !== drag?.id || !drag.moved && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 7) return;
    drag.moved = true; this.#place = { ...this.#place, left: event.clientX < innerWidth / 2, y: Math.max(.04, Math.min(.96, event.clientY / innerHeight)) }; this.#stand();
  };
  #up = (event: PointerEvent) => { if (event.pointerId !== this.#drag?.id) return; this.#dragged = Boolean(this.#drag.moved); this.#drag = undefined; if (this.#dragged) placeStar(this.#place); };
  /** Let go of without being put down: it is back where it was. */
  #lost = () => { if (!this.#drag) return; this.#drag = undefined; this.#place = starPlace(); this.#stand(); };
  /** The press that ends a drag is none; one from the keyboard always is. */
  #click = (event: MouseEvent) => { const dragged = this.#dragged && event.detail > 0; this.#dragged = false; if (!dragged) void this.#press(); };

  render() {
    const label = koEn('레미니크 부르기', 'Call Reminique');
    return html`<button type="button" aria-label=${label} title=${label + koEn(' · 드래그로 이동 (Alt+Shift+R)', ' · Drag to move (Alt+Shift+R)')} aria-keyshortcuts="Alt+Shift+R"
      @pointerdown=${this.#down} @pointermove=${this.#move} @pointerup=${this.#up} @pointerleave=${() => this.#light?.lean()} @lostpointercapture=${this.#lost} @click=${this.#click}><canvas aria-hidden="true"></canvas></button>`;
  }
  static styles = [base, css`
    :host { position: fixed; right: 15px; top: clamp(32px, var(--at), calc(100% - 32px)); translate: 0 -50%; z-index: var(--layer-star); width: 54px; height: 54px; contain: layout; }
    :host([data-left]) { left: var(--beside-menu, 79px); right: auto; }
    :host-context([data-ui-viewport=mobile]) { --beside-menu: 15px; }
    @media (max-width: 720px) { :host { --beside-menu: 15px; } }
    @media (max-width: 400px) { :host { --beside-menu: 8px; right: 8px; } }
    button { display: flex; align-items: center; justify-content: center; width: 100%; height: 100%; padding: 0; border: 0; border-radius: 50%; background: none; touch-action: none; user-select: none; cursor: grab; }
    button:active { cursor: grabbing; }
    button:focus-visible { border-radius: 50%; }
    canvas { flex: none; width: 116px; aspect-ratio: 18 / 11; pointer-events: none; transition: opacity .9s, scale .9s, filter .9s; }
    canvas:not([data-own]) { filter: drop-shadow(var(--star-small-glow)); }
    :host([data-quiet]) button:not(:hover, :focus-visible) canvas { opacity: .42; scale: .68; filter: saturate(.35); }
    @container style(--motion: reduced) { canvas { transition: none; } }
  `];
}
customElements.define('awiw-star-corner', StarCorner);
export const mountStar = () => { document.body.append(new StarCorner()); };
