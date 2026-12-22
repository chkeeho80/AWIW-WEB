// Director › Film: the same board shown as the film it is making instead of as its cards. It only reads the board and asks for the same
// things the cards ask for. Before there is a film it is the steps that lead to one (film-steps.ts); then the film is watched here
// (film-watch.ts). Over both lie the other films (film-shelf.ts).
import { css, html } from 'lit';
import { base } from '../../parts/base.ts';
import { DeskPart } from './part.ts';
import { FilmClock } from './sound-rules.ts';
import { phaseOf } from './film-rules.ts';
import { filmStyles } from './film-parts.ts';
import './film-shelf.ts';
import './film-steps.ts';
import type { Chosen } from './film-steps.ts';
import './film-watch.ts';
import type { FilmWatch } from './film-watch.ts';
import { tr } from './words.ts';

/** How long after a look is chosen the film stands open though none of its cuts is made. */
const GROWS = 600000;

export class DirectorFilm extends DeskPart {
  static properties = { shelf: { state: true }, materials: { state: true } };
  declare shelf: boolean;
  declare materials: boolean;
  #chosen: Chosen | null = null;
  #chosenAt = 0;
  static styles = [base, filmStyles, css`
    :host { position: absolute; z-index: var(--layer-canvas-film); inset: 0; overflow: hidden; background: var(--film-ground); color: var(--film-ink); user-select: none; --side: clamp(28px, 4vw, 70px); }
    .corner { position: absolute; z-index: var(--layer-canvas-3); left: var(--side); right: var(--side); top: 10px; display: flex; justify-content: space-between; font-size: var(--font-size-14); pointer-events: none; }
    .corner button { padding: 6px 0; pointer-events: auto; }
    /* Clear of the floating menu, where the menu floats. */
    @media (min-width: 721px) and (min-height: 860px) { :host { --side: 84px; } }
  `];
  constructor() { super(); this.shelf = this.materials = false; }
  key(event: KeyboardEvent) { if (!this.shelf) this.renderRoot.querySelector<FilmWatch>('awiw-film-watch')?.key(event); }
  render() {
    const { desk } = this, { rows } = new FilmClock(desk, desk.view.soundJoin()), chosen = Date.now() - this.#chosenAt < GROWS;
    const phase = phaseOf(desk, { anyMade: rows.some(row => row.made), cuts: rows.length, chosen, materials: this.materials }), watching = phase === 'film';
    return html`<div @film-shelf=${(event: CustomEvent<boolean>) => { this.shelf = event.detail; }} @film-materials=${(event: CustomEvent<boolean>) => { this.materials = event.detail; }} @film-chosen=${(event: CustomEvent<Chosen>) => { this.#chosen = event.detail; this.#chosenAt = Date.now(); }}>
      ${watching ? html`<awiw-film-watch .desk=${desk} .chosen=${chosen ? this.#chosen : null}></awiw-film-watch>` : html`<awiw-film-steps .desk=${desk} .phase=${phase}></awiw-film-steps>`}
      <div class="corner">${watching ? '' : html`<button type="button" class="quiet" @click=${() => { this.shelf = true; }}>${desk.board!.name || tr('canvas')}</button>`}<button type="button" class="quiet" @click=${() => { desk.film = false; desk.paint(); }}>${tr('filmBoard')}</button></div>
      ${this.shelf ? html`<awiw-film-shelf .desk=${desk}></awiw-film-shelf>` : ''}</div>`;
  }
}
customElements.define('awiw-director-film', DirectorFilm);
