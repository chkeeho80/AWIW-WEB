// Making what a card shows larger: twice as large or 4K, how long that takes here, how far it is, and what it was before.
import { css, html } from 'lit';
import type { Board, Card, Size, Take } from '../../data/director-types.ts';
import { shownTake } from '../../data/director-board.ts';
import { kindOf } from '../../../shared/canvas-direct.js';
import { ENLARGE_TARGETS, enlargedSize, largerVideoSize } from '../../../shared/image-enlarge.js';
import { base, emit } from '../../parts/base.ts';
import { say } from './direct.ts';
import type { JoinClock } from './join-clock.ts';
import { sideStyles } from './open-card-styles.ts';
import { DeskPart, deskStyles } from './part.ts';
import './since.ts';

export const largerName = (target?: string) => target === '4k' ? '4K' : '2×';
/** The take a larger one was made from, as long as it is kept. */
export const smallerOf = (board: Board, id: string, take?: Take) => { while (take?.larger && take.did === 'enlarge') { const { of } = take; take = board.takes?.[id]?.find(row => row.id === of); } return take; };
/** About how long it takes, in the steps one thinks in. */
const about = (seconds: number) => seconds < 8 ? say('largerSoon') : seconds < 55 ? say('largerSeconds', { n: Math.max(10, Math.round(seconds / 10) * 10) }) : say('largerMinutes', { n: Math.max(1, Math.round(seconds / 60)) });

export class CardLarger extends DeskPart {
  static properties = { card: { attribute: false }, clock: { attribute: false }, changed: { type: Boolean } };
  declare card: Card;
  /** Of a film: its cuts. */
  declare clock?: JoinClock;
  /** The film shown is not what its card makes now. */
  declare changed: boolean;
  static styles = [base, deskStyles, sideStyles, css`
    :host { display: flex; flex: none; flex-direction: column; font-size: var(--font-size-open-small); line-height: 1.5; }
    :host([hidden]) { display: none; }
    .size { padding: calc(var(--u) * .2) 0; text-align: left; line-height: 1.2; }
    .size b, .share { display: block; font-size: var(--font-size-open-value); font-weight: var(--weight-medium); letter-spacing: -.02em; transition: color .2s; }
    .size:hover b, .size[aria-pressed=true] b, .share { color: var(--canvas-accent); }
    .size small { display: block; }
    .size:disabled { opacity: .35; cursor: default; }
    .share { font-variant-numeric: tabular-nums; }
    .was { touch-action: none; }
    @container style(--motion:reduced) { .size b { transition: none; } }
  `];
  constructor() { super(); this.changed = false; }
  protected get live() { return Boolean(this.desk.board && this.desk.view.card(this.card.id)); }
  /** What would be made larger: its size, and of how many frames. */
  get #from(): { size: Size; frames: number } | null {
    const { desk, card, clock } = this, board = desk.board!;
    if (kindOf(card) === 'join') { const cuts = clock?.cuts || [], first = cuts[0], size = first?.size; return size && cuts.every(cut => cut.ready) ? { size, frames: Math.round(clock!.seconds * first.fps) } : null; }
    const take = smallerOf(board, card.id, shownTake(board, card.id)) || shownTake(board, card.id); return take?.size ? { size: take.size, frames: take.kind === 'image' ? 1 : take.frames || Math.round((take.seconds || 0) * (take.fps || 24)) || 1 } : null;
  }
  render() {
    const { desk, card } = this, board = desk.board!, own = desk.view.result(card), busy = desk.view.working(card), from = this.#from, shown = this.changed ? undefined : shownTake(board, card.id), now = shown?.larger, { active, pace } = board.state || {}, kind = card.kind === 'image' ? 'image' : 'video';
    if (busy && own?.enlarge) { this.hidden = false; const mine = active?.nodeId === card.id ? active : null;
      return html`<small>${say('larger')} · ${largerName(own.enlarge)}</small>${mine?.share !== undefined ? html`<b class="share" role="status">${Math.round(mine.share * 100)}%</b>` : mine ? html`<b class="share"><awiw-canvas-since .from=${mine.startedAt}></awiw-canvas-since></b>` : html`<span>${say('waits')}</span>`}
        <small>${say(mine && mine.share === undefined && kindOf(card) === 'join' ? 'largerJoins' : 'largerStays')}</small><button type="button" class="quiet" @click=${() => desk.go(desk.boards.stopMaking(card.id))}>${say('stop')}</button>`; }
    const rows = !from ? [] : ENLARGE_TARGETS.flatMap(target => { const [width, height] = from.size, size = (kind === 'image' ? enlargedSize : largerVideoSize)({ width, height }, target), each = pace?.[`${kind}-${target}`]; return size ? [{ target, size, seconds: each ? each * size.width * size.height / 1e6 * from.frames : 0 }] : []; });
    this.hidden = !rows.length; if (!rows.length) return '';
    return html`<small>${say('larger')}</small>${rows.map(({ target, size, seconds }) => html`<button type="button" class="size" aria-pressed=${now === target} ?disabled=${busy} @click=${() => { if (now !== target) emit(this, 'make', { enlarge: target }); }}><b>${largerName(target)}</b><small>${now === target ? say('largerNow') : html`${size.width} × ${size.height}${seconds ? html`<br>${about(seconds)}` : ''}`}</small></button>`)}
      ${now && !busy ? html`<button type="button" class="quiet was" title=${say('largerWasHint')} @pointerenter=${() => emit(this, 'near', 'near')} @pointerleave=${() => emit(this, 'near', '')} @pointerdown=${(event: PointerEvent) => { (event.currentTarget as Element).setPointerCapture(event.pointerId); emit(this, 'near', 'was'); }} @pointerup=${() => emit(this, 'near', 'near')} @pointercancel=${() => emit(this, 'near', '')}>${say('largerWas')}</button>` : ''}`;
  }
}
customElements.define('awiw-canvas-larger', CardLarger);
declare global { interface HTMLElementTagNameMap { 'awiw-canvas-larger': CardLarger } }
