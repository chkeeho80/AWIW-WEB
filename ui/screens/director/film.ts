// Director › Film: the same board shown as the film it is making instead of as its cards. It only reads the board and asks for the same
// things the cards ask for. The film is watched here (film-watch.ts); over it lie the other films (film-shelf.ts). A board without cuts
// has no film: it is shown by its cards, or by the page a film begins on (start.ts, short.ts).
import { css, html } from 'lit';
import { base } from '../../parts/base.ts';
import { DeskPart } from './part.ts';
import { filmStyles } from './film-parts.ts';
import './film-shelf.ts';
import './film-watch.ts';
import type { FilmWatch } from './film-watch.ts';
import { tr } from './words.ts';

export class DirectorFilm extends DeskPart {
  static properties = { shelf: { state: true } };
  declare shelf: boolean;
  static styles = [base, filmStyles, css`
    :host { position: absolute; z-index: var(--layer-canvas-film); inset: 0; overflow: hidden; background: var(--film-ground); color: var(--film-ink); user-select: none; --side: clamp(28px, 4vw, 70px); }
    .corner { position: absolute; z-index: var(--layer-canvas-3); left: var(--side); right: var(--side); top: 10px; display: flex; justify-content: flex-end; font-size: var(--font-size-14); pointer-events: none; }
    .corner button { padding: 6px 0; pointer-events: auto; }
    /* Clear of the floating menu, where the menu floats. */
    @media (min-width: 721px) and (min-height: 860px) { :host { --side: 84px; } }
  `];
  constructor() { super(); this.shelf = false; }
  key(event: KeyboardEvent) { if (!this.shelf) this.renderRoot.querySelector<FilmWatch>('awiw-film-watch')?.key(event); }
  render() {
    const { desk } = this;
    return html`<div @film-shelf=${(event: CustomEvent<boolean>) => { this.shelf = event.detail; }}><awiw-film-watch .desk=${desk}></awiw-film-watch>
      <div class="corner"><button type="button" class="quiet" @click=${() => { desk.film = false; desk.paint(); }}>${tr('filmBoard')}</button></div>
      ${this.shelf ? html`<awiw-film-shelf .desk=${desk}></awiw-film-shelf>` : ''}</div>`;
  }
}
customElements.define('awiw-director-film', DirectorFilm);
