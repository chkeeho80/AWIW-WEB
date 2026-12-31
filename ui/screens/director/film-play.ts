// The joined film played where its cuts lie: the picture stands large on the card of the cut it is at and walks on to the next, the
// rest of the board dark behind it.
import { css, html } from 'lit';
import { base } from '../../parts/base.ts';
import { DeskPart, deskStyles } from './part.ts';
import { tr } from './words.ts';
import { JoinClock } from './join-clock.ts';
import { hold } from './surface.ts';

const GROWN = 1.32, EDGE = 24, MENU = 76;
export class FilmPlay extends DeskPart {
  static styles = [base, deskStyles, css`
    :host { position: absolute; z-index: var(--layer-canvas-tool); inset: 0; background: color-mix(in srgb, var(--canvas-ground) 74%, transparent); cursor: pointer; }
    @container style(--motion:full) { :host { animation: dark .5s both; } }
    video { position: absolute; border-radius: var(--radius-film); background: var(--canvas-black); object-fit: cover; box-shadow: var(--shadow-film); transition: left .8s var(--ease-film), top .8s var(--ease-film), width .8s var(--ease-film), height .8s var(--ease-film); }
    .along { position: absolute; left: 0; bottom: 0; height: 3px; background: var(--canvas-accent); }
    @keyframes dark { from { opacity: 0; } }
    :host-context([data-motion=reduced]), :host-context([data-motion=reduced]) * { animation: none; transition: none; }
  `];
  #frame = 0;
  /** Where each cut lies in the film. */
  #clock?: JoinClock;
  protected boardMoved() { this.#stand(); }
  connectedCallback() { super.connectedCallback(); this.addEventListener('click', this.#end); this.addEventListener('wheel', this.#end); }
  disconnectedCallback() { super.disconnectedCallback(); cancelAnimationFrame(this.#frame); this.removeEventListener('click', this.#end); this.removeEventListener('wheel', this.#end); }
  #end = () => { this.desk.playing = ''; this.desk.paint(); };
  key(event: KeyboardEvent) {
    const video = this.renderRoot.querySelector('video'); if (event.key === 'Escape') this.#end(); else if (event.key === ' ' && video) { event.preventDefault(); if (video.paused) void video.play(); else video.pause(); }
  }
  get #film() { return this.desk.view.card(this.desk.playing); }
  protected firstUpdated() { this.#stand(); const video = this.renderRoot.querySelector('video'); void video?.play().catch(this.desk.report); this.#frame = requestAnimationFrame(this.#tick); }
  #tick = () => { this.#stand(); this.#frame = requestAnimationFrame(this.#tick); };
  /** Puts the picture on the card of the cut it is at. */
  #stand() {
    const video = this.renderRoot.querySelector('video'), film = this.#film, { desk } = this; if (!video || !film) return;
    const clock = this.#clock ||= new JoinClock(desk, () => this.#film, () => null, () => {}); clock.read(); const rows = clock.cuts, total = clock.seconds, t = video.currentTime * (video.duration ? total / video.duration : 1), row = [...rows].reverse().find(item => t >= item.at) || rows[0], card = row?.card || film, { surface } = desk;
    this.renderRoot.querySelector<HTMLElement>('.along')!.style.width = video.currentTime / (video.duration || 1) * 100 + '%';
    const { k } = surface.view, [x, y] = surface.toScreen(card.x, card.y), w = card.w * k * GROWN, h = w * desk.shape(film), left = hold(x - (w - card.w * k) / 2, MENU, surface.width - w - EDGE), top = hold(y - (h - h / GROWN) / 2, EDGE, surface.height - h - EDGE), stands = [left, top, w, h].map(Math.round).join();
    if (stands === this.dataset.stands) return; this.dataset.stands = stands; Object.assign(video.style, { left: left + 'px', top: top + 'px', width: w + 'px', height: h + 'px' });
  }
  render() { const film = this.#film, shown = film && this.desk.media(film); return shown ? html`<video src=${shown.url} aria-label=${tr('playFilm')} playsinline @ended=${this.#end}></video><div class="along"></div>` : ''; }
}
customElements.define('awiw-canvas-film-play', FilmPlay);
declare global { interface HTMLElementTagNameMap { 'awiw-canvas-film-play': FilmPlay } }
