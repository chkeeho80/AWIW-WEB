// The frames round groups of cards.
import { css, html } from 'lit';
import { repeat } from 'lit/directives/repeat.js';
import type { Group } from '../../data/director-types.ts';
import { base } from '../../parts/base.ts';
import { deskStyles, DeskPart } from './part.ts';
import { around } from './surface.ts';
import { tr } from './words.ts';

export class CanvasGroups extends DeskPart {
  static properties = { naming: { state: true } };
  /** The group whose name is being typed. */
  declare naming: string;
  static styles = [base, deskStyles, css`
    :host { position: absolute; left: 0; top: 0; }
    .group { position: absolute; border: 1.5px dashed var(--canvas-line); border-radius: var(--radius-18); background: color-mix(in srgb, var(--canvas-soft) 5%, transparent); cursor: grab; }
    .head { position: absolute; left: 14px; right: 12px; top: 8px; display: flex; align-items: center; gap: 8px; height: 30px; }
    .name { padding: 1px 4px; border-radius: var(--radius-4); color: var(--canvas-soft); font-weight: var(--weight-medium); white-space: nowrap; }
    input.name { width: 220px; border: 0; background: var(--canvas-panel); box-shadow: var(--shadow-canvas-focus); color: var(--canvas-ink); outline: none; }
    .head .btn { margin-left: auto; color: var(--canvas-soft); }
    .folded { display: flex; align-items: center; gap: 10px; min-width: 240px; padding: 12px 14px; border-style: solid; background: var(--canvas-panel); white-space: nowrap; }
    .folded .name { color: var(--canvas-ink); font-size: var(--font-size-14); }
    .count { margin-right: auto; color: var(--canvas-soft); }
  `];
  #leaveMoves?: () => void;
  connectedCallback() { super.connectedCallback(); this.#leaveMoves = this.desk.followMoves(() => this.requestUpdate()); }
  disconnectedCallback() { super.disconnectedCallback(); this.#leaveMoves?.(); }
  rename(id: string) { this.naming = id; void this.updateComplete.then(() => { const field = this.renderRoot.querySelector<HTMLInputElement>('input.name'); field?.focus(); field?.select(); }); }

  #name(group: Group) {
    if (this.naming !== group.id) return html`<span class="name" data-group-name>${this.desk.groupName(group)}</span>`;
    const keep = (event: Event) => { if (!this.naming) return; this.naming = ''; group.name = (event.target as HTMLInputElement).value.trim().slice(0, 120); this.desk.boards.touch(); this.desk.paint(); };
    const keys = (event: KeyboardEvent) => { event.stopPropagation(); if (event.key === 'Enter' || event.key === 'Escape') { event.preventDefault(); (event.target as HTMLElement).blur(); } };
    return html`<input class="name" .value=${group.name} maxlength="120" @blur=${keep} @keydown=${keys}>`;
  }
  #group(group: Group) {
    const { view, surface } = this.desk, fold = (text: string) => html`<button type="button" class="btn plain small" @click=${() => this.desk.fold(group)}>${tr(text)}</button>`;
    if (group.folded) {
      const cards = view.cards(group.nodeIds);
      return cards.length ? html`<div class="group folded" data-group=${group.id} style="left:${Math.min(...cards.map(card => card.x))}px;top:${Math.min(...cards.map(card => card.y))}px">${this.#name(group)}<span class="count">${tr('groupCount', { count: cards.length })}</span>${fold('groupOpen')}</div>` : '';
    }
    const boxes = [...surface.boxes(group.nodeIds).values()];
    if (!boxes.length) return '';
    const { left, top, right, bottom } = around(boxes);
    return html`<div class="group" data-group=${group.id} style="left:${left - 22}px;top:${top - 46}px;width:${right - left + 44}px;height:${bottom - top + 68}px"><div class="head">${this.#name(group)}${fold('groupFold')}</div></div>`;
  }
  render() {
    const { board } = this.desk;
    if (!board) return '';
    return repeat(board.groups, group => group.id, group => this.#group(group));
  }
}
customElements.define('awiw-canvas-groups', CanvasGroups);
declare global { interface HTMLElementTagNameMap { 'awiw-canvas-groups': CanvasGroups } }
