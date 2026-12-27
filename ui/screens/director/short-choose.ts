// The faces, or the looks of a place, a short waits for: spread over the card they are for. The one pressed is it, and the making goes on.
import { css, html } from 'lit';
import { repeat } from 'lit/directives/repeat.js';
import type { Card, Size, Take } from '../../data/director-types.ts';
import { takeShown } from '../../data/director-board.ts';
import { choicesOf, isSong } from '../../../shared/canvas-short.js';
import { base } from '../../parts/base.ts';
import { nameOf } from './direct.ts';
import { materialSpots } from './mv-rules.ts';
import { pageOf } from './pen.ts';
import { Floating, deskStyles } from './part.ts';
import { facesOf } from './person-view.ts';
import { words } from './short-rules.ts';
import { hold } from './surface.ts';
import type { Point } from './surface.ts';

const LOOKS = 3, EDGE = 24, TOP = 70, MENU = 76, GAP = 18;
class ShortChoose extends Floating {
  static styles = [base, deskStyles, css`
    :host { position: absolute; z-index: var(--layer-canvas-tool); isolation: isolate; display: flex; flex-direction: column; align-items: center; gap: calc(var(--short) * 14); }
    p, .fan, .none { position: relative; }
    p { font-size: var(--font-size-short-lead); font-weight: var(--weight-bold); text-shadow: var(--shadow-direct-clock); animation: come .5s var(--ease-short) both; }
    .fan { display: flex; gap: calc(var(--short) * 12); }
    .fan button { position: relative; width: calc(var(--short) * 176); aspect-ratio: 3 / 4; padding: 0; overflow: hidden; border: 0; border-radius: var(--radius-short-small); background: var(--canvas-card); box-shadow: var(--shadow-short-held); cursor: pointer; animation: come .7s var(--ease-short) both; animation-delay: calc(var(--i) * 60ms); transition: transform .3s var(--ease-short), opacity .3s; }
    .fan.places button { width: calc(var(--short) * 340); aspect-ratio: 16 / 9; }
    .fan:hover button:not(:hover) { opacity: .5; } .fan button:is(:hover, :focus-visible) { transform: translateY(calc(var(--short) * -8)) scale(1.03); }
    img { display: block; width: 100%; height: 100%; object-fit: cover; } .fan:not(.places) img { object-position: 50% 20%; }
    :host::before { content: ''; position: absolute; inset: calc(var(--short) * -90) calc(var(--short) * -160); background: radial-gradient(closest-side, var(--canvas-ground) 55%, transparent); opacity: .86; pointer-events: none; }
    .none { padding: 7px 16px; border: 0; border-radius: var(--radius-pill); background: var(--canvas-panel); color: var(--canvas-ink); font-size: var(--font-size-short-small); cursor: pointer; transition: color .2s; } .none:hover { color: var(--canvas-accent); }
    @keyframes come { from { opacity: 0; transform: translateY(calc(var(--short) * 60)) scale(.7); } }
    :host-context([data-motion=reduced]) * { animation: none; transition: none; }
  `];
  get #card(): Card | undefined { const { board, view, opened, playing, laying } = this.desk; return opened || playing || laying || !board?.short?.laid ? undefined : view.card(choicesOf(board)[0]); }
  protected spot([w, h]: Size): Point | null {
    const card = this.#card, { surface } = this.desk; if (!card) return null;
    // (On a song it stands over the material the choice is for, not over its card.)
    const { short } = this.desk.board!; if (this.desk.planning && isSong(short)) { const { u, ox, oy } = pageOf(surface), place = materialSpots(short!.materials).get(Object.entries(short!.cards || {}).find(([, id]) => id === card.id)?.[0] || ''); return [hold(ox + (place ? place.x + place.w / 2 : 960) * u - w / 2, MENU, surface.width - w - EDGE), oy + 820 * u - h]; }
    const { k } = surface.view, [x, y] = surface.toScreen(card.x + card.w / 2, card.y), under = y + card.w * this.desk.shape(card) * k, above = y - h - GAP;
    return [hold(x - w / 2, MENU, surface.width - w - EDGE), above >= TOP ? above : hold(under + GAP, TOP, surface.height - h - EDGE)];
  }
  render() {
    const { desk } = this, card = this.#card, face = card?.kind === 'character', all: Take[] = card ? face ? facesOf(desk, card) : (desk.board!.takes?.[card.id] || []).slice(-LOOKS) : []; this.hidden = !card || desk.view.working(card) || desk.board!.state?.short?.nodeId === card.id;
    if (!card || this.hidden) return '';
    return html`<p>${words(face ? 'chooseFace' : 'choosePlace', { name: nameOf(desk, card) })}</p>
      <div class="fan ${face ? '' : 'places'}">${repeat(all, take => take.id, (take, at) => { const shown = takeShown(desk.board!, take); return html`<button type="button" style="--i:${at}" aria-label=${String(at + 1)} @click=${() => desk.go(desk.boards.short({ do: 'choose', nodeId: card.id, takeId: take.id }))}><img src=${shown.thumb || shown.url} alt=""></button>`; })}</div>
      <button type="button" class="none" @click=${() => desk.go(desk.boards.short({ do: 'other', nodeId: card.id }))}>${words('none')}</button>`;
  }
}
customElements.define('awiw-canvas-short-choose', ShortChoose);
