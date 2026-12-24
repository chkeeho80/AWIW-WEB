// The picked cards' tools, over them: icons, each opening into its name under the pointer.
import { css, html } from 'lit';
import type { Size } from '../../data/director-types.ts';
import { base } from '../../parts/base.ts';
import { ICON } from './icons.ts';
import { deskStyles, Floating } from './part.ts';
import { around, hold } from './surface.ts';
import type { Point } from './surface.ts';
import { tr } from './words.ts';

export class CanvasTools extends Floating {
  static styles = [base, deskStyles, css`
    :host { position: absolute; display: flex; align-items: center; gap: 2px; padding: 4px; border: 1px solid var(--canvas-line); border-radius: var(--radius-14); background: var(--canvas-panel); box-shadow: var(--shadow-canvas-float); white-space: nowrap; }
    .btn { gap: 0; height: 32px; min-width: 32px; padding: 0 8px; border-color: transparent; background: transparent; color: var(--canvas-soft); text-decoration: none; transition: color .22s ease; }
    .btn:hover:not(:disabled), .btn:focus-visible { border-color: transparent; color: var(--canvas-accent); outline: none; }
    .btn.danger:hover:not(:disabled) { border-color: transparent; }
    span { max-width: 0; overflow: hidden; opacity: 0; mask-image: linear-gradient(90deg, var(--canvas-black) 70%, transparent); transition: max-width .28s cubic-bezier(.4, 0, .2, 1), margin-left .28s cubic-bezier(.4, 0, .2, 1), opacity .18s ease; }
    .btn:hover span, .btn:focus-visible span { max-width: 180px; margin-left: 7px; opacity: 1; mask-image: none; transition: max-width .42s cubic-bezier(.22, 1, .36, 1), margin-left .42s cubic-bezier(.22, 1, .36, 1), opacity .3s ease .05s; }
    i { width: 1px; height: 18px; margin: 0 2px; background: var(--canvas-line); }
    :host-context([data-motion=reduced]) span { transition: none; }
  `];
  /** Its width with every name folded: a name opening under the pointer pushes only what is to its right. */
  #folded = 0;
  protected spot([w, h]: Size): Point | null {
    const { surface, picked } = this.desk, boxes = [...surface.boxes(picked).values()];
    if (!boxes.length) return null;
    if (!this.matches(':hover') || !this.#folded) this.#folded = w;
    const { left, right, top } = around(boxes), [x, y] = surface.toScreen((left + right) / 2, top), half = this.#folded / 2;
    return [hold(x, half + 12, surface.width - half - 12) - half, Math.max(y - 10, 58 + h) - h];
  }
  render() {
    const { desk } = this, cards = desk.pickedCards, { direct } = desk.board!, one = cards.length === 1 ? cards[0] : null, shown = one && one.kind !== 'text' ? desk.media(one) : null, line = html`<i></i>`;
    const tool = (icon: unknown, label: string, does: () => unknown, hint = '', cls = '') => html`<button type="button" class="btn ${cls}" aria-label=${tr(label)} title=${hint ? tr(hint) : tr(label)} @click=${does}>${icon}<span>${tr(label)}</span></button>`;
    const whole = !direct && one?.kind === 'video' && one.mode === 'join' && !Number.isFinite(one.at), group = desk.board!.groups.find(row => row.nodeIds.length === cards.length && row.nodeIds.every(id => desk.picked.has(id)));
    const open = (change: () => void) => () => { change(); desk.paint(); };
    return html`${whole ? tool(ICON.cut, 'trimOpen', open(() => { desk.trimming = one.id; desk.soundOpen = false; }), 'trimOpenHint') : ''}
      ${!direct && one?.kind === 'video' && shown?.kind === 'video' ? html`${tool(ICON.image, 'grabOpen', open(() => { desk.strip = { id: one.id }; }), 'grabOpenHint')}${line}` : ''}
      ${one && shown?.kind === 'image' && direct ? html`${tool(ICON.image, 'changePicture', () => desk.addNext(one, 'image'))}${line}` : one && shown?.kind === 'image' ? html`${tool(ICON.image, one.kind === 'character' ? 'personPicture' : 'changePicture', () => desk.addNext(one, 'image'))}${tool(ICON.video, 'toVideo', () => desk.addNext(one, 'video'))}${one.kind === 'image' ? tool(ICON.image, 'larger', () => desk.go(desk.enlarge(one)), 'largerHint') : ''}${line}` : ''}
      ${cards.length > 1 && cards.every(card => card.kind === 'video' && desk.media(card)) ? html`${tool(ICON.video, 'joinTool', () => desk.go(desk.join()))}${line}` : ''}
      ${whole ? html`${tool(ICON.audio, 'soundOpen', open(() => { desk.soundOpen = true; desk.trimming = ''; }))}${line}` : ''}
      ${tool(ICON.ai, 'askAi', () => desk.talk.open(cards.map(card => card.id)))}${tool(ICON.copy, 'duplicate', () => desk.duplicate())}
      ${group ? tool(ICON.group, 'ungroup', () => desk.ungroup(group.id)) : cards.length > 1 ? tool(ICON.group, 'groupUp', () => desk.group()) : ''}
      ${!desk.board!.preset ? '' : cards.every(card => desk.isAside(card)) ? tool(ICON.group, 'bringBack', () => desk.go(desk.setAside(false)), 'bringBackHint') : tool(ICON.group, 'setAside', () => desk.go(desk.setAside(true)), 'setAsideHint')}
      ${one && shown ? html`<a class="btn" href=${shown.url} download=${desk.view.titleOf(one)} aria-label=${tr('download')} title=${tr('download')}>${ICON.down}<span>${tr('download')}</span></a>` : ''}
      ${tool(ICON.trash, 'remove', () => desk.remove(), '', 'danger')}`;
  }
}
customElements.define('awiw-canvas-tools', CanvasTools);
declare global { interface HTMLElementTagNameMap { 'awiw-canvas-tools': CanvasTools } }
