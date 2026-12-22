// The frames round groups of cards, and above each stage's frame the dot that says where it stands: the stage that waits for the
// person hops now and then; pressed, it grows into a pill with its buttons.
import { css, html } from 'lit';
import { repeat } from 'lit/directives/repeat.js';
import type { Group } from '../../data/director-types.ts';
import { base } from '../../parts/base.ts';
import { deskStyles, DeskPart } from './part.ts';
import { around } from './surface.ts';
import { tr } from './words.ts';

export class CanvasStageDot extends DeskPart {
  static properties = { group: { attribute: false }, standing: { reflect: true }, open: { type: Boolean, reflect: true } };
  declare group: Group;
  /** 'wait' for the person, 'changed' since approved, or 'done'. */
  declare standing: 'wait' | 'changed' | 'done';
  declare open: boolean;
  static styles = [base, deskStyles, css`
    :host { position: absolute; left: -2px; bottom: calc(100% + 10px); transform: scale(var(--unzoom, 1)); transform-origin: left bottom; font-weight: var(--weight-bold); white-space: nowrap; cursor: default; color: var(--canvas-on-stage); --dot: var(--canvas-stage); }
    :host([standing=done]) { color: var(--canvas-white); --dot: var(--canvas-done); }
    .pill { position: relative; display: flex; align-items: center; width: 20px; height: 20px; border-radius: var(--radius-16); background: var(--dot); box-shadow: var(--shadow-canvas-float); transition: width .34s cubic-bezier(.3, 1.25, .4, 1), height .26s cubic-bezier(.3, 1.3, .4, 1); }
    :host([standing=done]:not([open])) .pill { width: 14px; height: 14px; }
    :host([open]) .pill { height: 34px; overflow: hidden; }
    .dot { position: absolute; inset: 0 auto 0 0; width: 20px; height: auto; padding: 0; border: 0; border-radius: var(--radius-16); background: transparent; cursor: pointer; }
    .dot::before { content: ""; position: absolute; left: 16px; top: 50%; width: 8px; height: 8px; border-radius: var(--radius-50pct); background: currentColor; opacity: 0; transform: translate(-50%, -50%) scale(0); transition: transform .2s, opacity .2s; }
    :host([open]) .dot::before { opacity: .85; transform: translate(-50%, -50%); }
    .dot::after { content: ""; position: absolute; left: -6px; top: -6px; width: 28px; height: 28px; border: 2px solid var(--dot); border-radius: var(--radius-50pct); opacity: 0; pointer-events: none; }
    :host(:not([open]):not([standing=done])) .pill { animation: hop 2.6s ease-in-out infinite; }
    :host(:not([open]):not([standing=done])) .dot::after { animation: ring 2.6s ease-out infinite; }
    .panel { display: inline-flex; align-items: center; gap: 6px; flex: none; padding: 0 6px 0 30px; border: 0; background: none; box-shadow: none; opacity: 0; visibility: hidden; transform: translateX(-10px); transition: opacity .14s, transform .2s, visibility 0s .2s; }
    :host([open]) .panel { opacity: 1; visibility: visible; transform: none; transition: opacity .22s .2s, transform .3s cubic-bezier(.3, 1.3, .4, 1) .16s; }
    .btn { height: 24px; padding: 0 12px; border: 0; border-radius: var(--radius-pill); background: var(--canvas-on-stage); color: var(--canvas-stage-ink); font-size: var(--font-size-12); font-weight: var(--weight-bold); }
    .btn:hover { background: var(--canvas-black); color: var(--canvas-white); }
    :host([standing=done]) .btn { background: color-mix(in srgb, var(--canvas-black) 28%, transparent); color: var(--canvas-white); }
    .hint { padding-right: 6px; font-weight: var(--weight-medium); opacity: .85; }
    @keyframes hop { 0%, 58%, 74%, 86%, 100% { transform: translateY(0); } 66% { transform: translateY(-8px); } 80% { transform: translateY(-3px); } }
    @keyframes ring { 0%, 60% { opacity: 0; transform: scale(.6); } 70% { opacity: .8; transform: scale(.9); } 100% { opacity: 0; transform: scale(1.6); } }
    :host-context([data-motion=reduced]) :is(.pill, .panel, .dot::before) { transition: none; }
    :host-context([data-motion=reduced]) :is(.pill, .dot::after) { animation: none; }
  `];
  /** The pill is as wide as its buttons: a width cannot be eased to "as wide as it needs", so it is measured. */
  updated() { const pill = this.renderRoot.querySelector<HTMLElement>('.pill')!, panel = this.renderRoot.querySelector<HTMLElement>('.panel')!; pill.style.width = this.open ? `${Math.ceil(panel.scrollWidth) + 1}px` : ''; }
  render() {
    const { desk, group, standing, open } = this, { talk } = desk, key = desk.view.steps().find(row => row.group?.id === group.id)?.key || '', voices = key === 'voices';
    const label = tr(voices ? standing === 'done' ? 'stageTag_voicesDone' : 'stageTag_voices' : 'stageTag_' + standing), act = (text: string, does: () => unknown) => html`<button type="button" class="btn" @click=${does}>${tr(text)}</button>`;
    return html`<div class="pill"><button type="button" class="dot" aria-expanded=${open} aria-label=${label} title=${label} @click=${() => { desk.stage = open ? '' : group.id; desk.paint(); }}></button>
      <div class="panel" ?inert=${!open}><span>${label}</span>${standing === 'done' ? group.approved ? act('groupUnapprove', () => desk.go(talk.unapprove(group))) : ''
        : voices ? html`<span class="hint">${tr('stageTagVoicesHint')}</span>`
        : html`${act('groupApprove', () => desk.go(talk.approve(group)))}${act('groupRevise', () => talk.revise(group))}${['pictures', 'places', 'props'].includes(key) ? act('groupRedo', () => desk.go(talk.redo(group))) : ''}`}</div></div>`;
  }
}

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
  #dot(group: Group) {
    const row = this.desk.view.steps().find(step => step.group?.id === group.id);
    return row && (row.done || row.current) ? html`<awiw-canvas-stage-dot .desk=${this.desk} .group=${group} .standing=${row.done ? 'done' : group.approved?.changed ? 'changed' : 'wait'} ?open=${this.desk.stage === group.id}></awiw-canvas-stage-dot>` : '';
  }
  #group(group: Group, elsewhere: Set<string>) {
    const { view, surface } = this.desk, fold = (text: string) => html`<button type="button" class="btn plain small" @click=${() => this.desk.fold(group)}>${tr(text)}</button>`;
    if (group.folded) {
      const cards = view.cards(group.nodeIds);
      return cards.length ? html`<div class="group folded" data-group=${group.id} style="left:${Math.min(...cards.map(card => card.x))}px;top:${Math.min(...cards.map(card => card.y))}px">${this.#dot(group)}${this.#name(group)}<span class="count">${tr('groupCount', { count: cards.length })}</span>${fold('groupOpen')}</div>` : '';
    }
    const boxes = [...surface.boxes(group.nodeIds.filter(id => view.isCutGroup(group) || !elsewhere.has(id))).values()];
    if (!boxes.length) return '';
    const { left, top, right, bottom } = around(boxes);
    return html`<div class="group" data-group=${group.id} style="left:${left - 22}px;top:${top - 46}px;width:${right - left + 44}px;height:${bottom - top + 68}px">${this.#dot(group)}<div class="head">${this.#name(group)}${fold('groupFold')}</div></div>`;
  }
  render() {
    const { board, view } = this.desk;
    if (!board) return '';
    // A picture that stands in a cut's column stays in the group it was approved in: that group's frame goes round what is still its own.
    const inCut = new Set(board.groups.filter(group => view.isCutGroup(group)).flatMap(group => group.nodeIds));
    return repeat(board.groups, group => group.id, group => this.#group(group, inCut));
  }
}
customElements.define('awiw-canvas-stage-dot', CanvasStageDot);
customElements.define('awiw-canvas-groups', CanvasGroups);
declare global { interface HTMLElementTagNameMap { 'awiw-canvas-stage-dot': CanvasStageDot; 'awiw-canvas-groups': CanvasGroups } }
