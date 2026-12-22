// Bringing a character in: everyone who has approved pictures, one press away.
import { css, html } from 'lit';
import { assetUrl } from '../../data/director-board.ts';
import type { Person } from '../../data/director-board.ts';
import { base } from '../../parts/base.ts';
import { DeskPart, deskStyles } from './part.ts';
import { tr } from './words.ts';

class CanvasPeople extends DeskPart {
  static properties = { people: { state: true } };
  declare people: Person[] | null;
  static styles = [base, deskStyles, css`
    :host { position: absolute; z-index: var(--layer-canvas-window); inset: 0; display: flex; align-items: center; justify-content: center; background: var(--canvas-shade); }
    .panel { display: flex; flex-direction: column; gap: 10px; width: min(760px, calc(100% - 48px)); max-height: calc(100% - 96px); padding: 14px; }
    header { display: flex; align-items: center; justify-content: space-between; font-size: var(--font-size-14); font-weight: var(--weight-bold); }
    .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(112px, 1fr)); gap: 8px; min-height: 0; overflow-y: auto; }
    .grid button { position: relative; aspect-ratio: 1; padding: 0; overflow: hidden; border: 1px solid var(--canvas-line); border-radius: var(--radius-10); background: var(--canvas-black); cursor: pointer; }
    .grid button:hover, .grid button:focus-visible { border-color: var(--canvas-accent); }
    img { display: block; width: 100%; height: 100%; object-fit: cover; object-position: 50% 20%; }
    .grid span { position: absolute; inset: auto 0 0; padding: 4px 8px; background: var(--canvas-shade); color: var(--canvas-white); font-size: var(--font-size-12); text-align: left; }
  `];
  constructor() { super(); this.people = null; this.addEventListener('click', event => { if (event.composedPath()[0] === this) this.#close(); }); }
  connectedCallback() { super.connectedCallback(); void this.desk.boards.people().then(rows => { this.people = rows; }, error => { this.desk.report(error); this.people = []; }); }
  #close() { this.desk.picking = null; this.desk.paint(); }
  #bring({ id, name, wear, pictures }: Person) { this.desk.go(this.desk.bring('character', { characterId: id, pictures, title: name.slice(0, 80), ...(wear ? { wear: wear.slice(0, 300) } : {}) })); }
  render() {
    const { people } = this;
    return html`<div class="panel" role="dialog" aria-label=${tr('characterPick')}><header>${tr('characterTitle')}<button type="button" class="btn" @click=${() => this.#close()}>${tr('close')}</button></header>
      ${people?.length ? html`<div class="grid">${people.map(row => html`<button type="button" @click=${() => this.#bring(row)}><img src=${assetUrl(row.pictures[0].assetId, 'thumbnail')} alt="" loading="lazy" draggable="false"><span class="cut">${row.name}</span></button>`)}</div>` : html`<p class="note">${tr(people ? 'noCharacters' : 'loading')}</p>`}</div>`;
  }
}
customElements.define('awiw-canvas-people', CanvasPeople);
