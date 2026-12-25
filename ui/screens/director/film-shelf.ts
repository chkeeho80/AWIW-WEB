// The other films, as a shelf of posters: each one's film plays under the pointer, and a lit empty frame stands for a new one.
import { getLocale } from '../../../shared/i18n.js';
import { css, html } from 'lit';
import { repeat } from 'lit/directives/repeat.js';
import { coverUrl, filmUrl } from '../../data/director-board.ts';
import type { BoardRow } from '../../data/director-types.ts';
import { base, emit } from '../../parts/base.ts';
import { wheelSideways } from '../../parts/wheel-sideways.ts';
import { filmStyles } from './film-parts.ts';
import { DeskPart } from './part.ts';
import { tr } from './words.ts';

class FilmShelf extends DeskPart {
  static properties = { naming: { state: true }, bin: { state: true } };
  declare naming: boolean;
  declare bin: boolean;
  static styles = [base, filmStyles, css`
    :host { position: absolute; z-index: var(--layer-canvas-menu); inset: 0; display: flex; flex-direction: column; padding: 40px 0 26px; background: var(--film-veil); backdrop-filter: blur(26px); animation: come .3s both; --side: clamp(28px, 4vw, 70px); --tall: min(56vh, 1100px); }
    header { display: flex; align-items: center; justify-content: space-between; padding: 0 var(--side); color: var(--film-amber); font-size: var(--font-size-15); letter-spacing: .14em; text-transform: uppercase; }
    header button { width: 40px; height: 40px; border-radius: var(--radius-50pct); font-size: var(--font-size-24); } header button:hover { background: var(--film-field); }
    .shelf { display: flex; flex: 1; align-items: center; gap: clamp(22px, 2vw, 40px); min-height: 0; padding: 0 var(--side); overflow: auto hidden; scrollbar-width: none; }
    .film { display: flex; flex: none; flex-direction: column; width: calc(var(--tall) * .5625); animation: slide .7s var(--ease-out) both; animation-delay: calc(var(--i) * 45ms); }
    .poster { position: relative; width: 100%; height: var(--tall); overflow: hidden; border-radius: var(--radius-18); background: linear-gradient(160deg, var(--film-say), var(--film-frame)); transition: transform var(--duration-slow) var(--ease-out), box-shadow var(--duration-slow); }
    .film:hover .poster { transform: translateY(-10px) scale(1.02); box-shadow: var(--shadow-film-lifted); }
    .poster img, .poster video { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
    .poster b { position: absolute; left: 22px; right: 22px; top: 40%; color: var(--film-dim); font-size: var(--font-size-film-poster); letter-spacing: -.02em; line-height: 1.25; text-align: left; overflow-wrap: anywhere; }
    .new .poster { background: radial-gradient(60% 40% at 50% 38%, color-mix(in srgb, var(--film-amber) 20%, transparent), transparent 70%), linear-gradient(160deg, var(--film-say), var(--film-frame)); color: var(--film-read); font-size: var(--font-size-36); }
    .title { margin-top: 18px; overflow: hidden; font-size: var(--font-size-film-name); text-overflow: ellipsis; white-space: nowrap; } .title.now { color: var(--film-amber); }
    .film input { height: 38px; margin-top: 12px; padding: 0 14px; border: 0; border-radius: var(--radius-pill); outline: none; background: var(--film-field); color: inherit; font-size: var(--font-size-18); }
    .day, .acts, footer { color: var(--film-dim); font-size: var(--font-size-14); } .day { margin-top: 4px; }
    .acts { display: flex; gap: 16px; height: 24px; margin-top: 6px; opacity: 0; transition: opacity var(--duration-base); } .film:hover .acts, .film:focus-within .acts { opacity: 1; }
    footer { display: flex; flex-wrap: wrap; align-items: baseline; gap: 26px; min-height: 30px; padding: 0 var(--side); } footer p { display: flex; gap: 10px; } footer p button { color: var(--film-amber); }
    @media (max-height: 800px) { :host { --tall: min(52vh, 1100px); padding-top: 24px; } }
    @keyframes come { from { opacity: 0; } }
    @keyframes slide { from { transform: translateX(60px); opacity: 0; } }
  `];
  constructor() { super(); this.naming = this.bin = false; }
  connectedCallback() { super.connectedCallback(); void this.desk.boards.readList().catch(() => {}); }
  #close() { emit(this, 'film-shelf', false); }
  #open(id: string) { this.#close(); if (id !== this.desk.board?.id) this.desk.go(this.desk.openBoard(id)); }
  #toggleBin() { if (this.bin) this.bin = false; else this.desk.go(this.desk.boards.readTrash().then(() => { this.bin = true; })); }
  protected updated() { const field = this.renderRoot.querySelector('input'); if (field && !field.matches(':focus')) field.select(); }

  #film(row: BoardRow, at: number) {
    const { desk } = this, mine = row.id === desk.board?.id, name = row.name || tr('canvas'), film = filmUrl(row), cover = coverUrl(row), done = () => { this.naming = false; };
    const run = (event: Event, on: boolean) => { const video = (event.currentTarget as Element).querySelector('video'); if (on) void video?.play().catch(() => {}); else video?.pause(); };
    return html`<div class="film" style="--i:${Math.min(at + 1, 12)}"><button type="button" class="poster" aria-label=${name} @mouseenter=${(event: Event) => run(event, true)} @mouseleave=${(event: Event) => run(event, false)} @click=${() => this.#open(row.id)}><b>${name}</b>
      ${film ? html`<video .muted=${true} loop playsinline preload="metadata" src="${film}#t=1.5"></video>` : cover ? html`<img src=${cover} alt="" loading="lazy" draggable="false" @error=${(event: Event) => { (event.target as HTMLElement).hidden = true; }}>` : ''}</button>
      ${mine && this.naming ? html`<input maxlength="120" .value=${row.name} @input=${(event: Event) => desk.boards.rename((event.target as HTMLInputElement).value)} @keydown=${(event: KeyboardEvent) => { if (event.key === 'Enter' && !event.isComposing || event.key === 'Escape') { event.preventDefault(); done(); } }}>` : html`<b class="title ${mine ? 'now' : ''}">${name}</b>`}
      <span class="day">${row.updatedAt ? new Date(row.updatedAt).toLocaleDateString(getLocale(), { month: 'short', day: 'numeric' }) : ''}</span>
      <span class="acts">${mine ? html`<button type="button" class="quiet" @click=${() => { this.naming = !this.naming; }}>${tr('filmListRename')}</button>` : ''}<button type="button" class="quiet" @click=${() => desk.go(desk.putAway(row.id))}>${tr('filmListBin')}</button></span></div>`;
  }
  render() {
    const { desk } = this, { boards, trash } = desk.boards, rows = [...boards].sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
    return html`<header><span>${tr('filmBoards')}</span><button type="button" class="quiet" aria-label=${tr('filmListClose')} @click=${this.#close}>×</button></header>
      <div class="shelf" @wheel=${wheelSideways} @click=${(event: Event) => { if (event.target === event.currentTarget) this.#close(); }}>
        <div class="film new" style="--i:0"><button type="button" class="poster" aria-label=${tr('filmListNew')} @click=${() => { this.#close(); desk.go(desk.newBoard()); }}>＋</button><b class="title">${tr('filmListNew')}</b></div>
        ${repeat(rows, row => row.id, (row, at) => this.#film(row, at))}</div>
      <footer><button type="button" class="quiet" aria-expanded=${this.bin} @click=${() => this.#toggleBin()}>${tr('filmListBinOpen')}</button>
        ${this.bin ? trash.length ? trash.map(row => html`<p><b>${row.name || tr('canvas')}</b><button type="button" @click=${() => desk.go(desk.boards.bringBack(row.key))}>${tr('filmListRestore')}</button></p>`) : html`<p>${tr('filmListBinEmpty')}</p>` : ''}</footer>`;
  }
}
customElements.define('awiw-film-shelf', FilmShelf);
