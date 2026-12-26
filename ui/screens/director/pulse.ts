// What is going on, in one place at the bottom right: the AI at work (which, how long, at what, what it last said) and the card
// being made with how many wait. Once the AI has stopped it says what it waits for; when all is over it says so and goes.
import { css, html } from 'lit';
import type { BoardState } from '../../data/director-types.ts';
import { base } from '../../parts/base.ts';
import { askStyles, doingOf, etaOf, leaveOf, restOf, runningOf, whoOf } from './asking.ts';
import { DeskPart, deskStyles, panelStyles } from './part.ts';
import { tr } from './words.ts';
import './since.ts';

const EDGE = 16, GAP = 8;

class CanvasPulse extends DeskPart {
  static properties = { folded: { type: Boolean, reflect: true } };
  declare folded: boolean;
  static styles = [base, deskStyles, panelStyles, askStyles, css`
    :host { z-index: var(--layer-canvas-bar); right: ${EDGE}px; display: flex; flex-direction: column; gap: 6px; width: 340px; max-width: calc(100% - 32px); padding: 10px 12px; border-radius: var(--radius-14); line-height: 1.5; animation: rise var(--duration-fast) var(--ease-out); }
    :host([folded]), :host([tucked]) { width: auto; min-width: 180px; }
    :host([folded]) > :not(header), :host([tucked]) > :not(header) { display: none; }
    :host([bad]) { border-color: var(--canvas-bad); }
    header { display: flex; align-items: center; gap: 7px; }
    header b { font-weight: var(--weight-bold); }
    header .btn { width: 22px; height: 22px; color: var(--canvas-soft); font-size: var(--font-size-15); }
    .shut, :host([folded]) .shut, :host([tucked]) .shut { display: none; }
    :host([folded]) .open, :host([tucked]) .open { display: none; }
    :host([folded]) .shut, :host([tucked]) .shut { display: inline-flex; }
    .clock { margin-left: auto; color: var(--canvas-soft); }
    .dot { width: 8px; height: 8px; background: var(--canvas-accent); animation: beat 1.4s ease-in-out infinite; }
    .dot.still { background: var(--canvas-soft); opacity: .55; animation: none; }
    .step { color: var(--canvas-soft); }
    .said { max-height: 9.5em; padding: 7px 9px; overflow-y: auto; overscroll-behavior: contain; scrollbar-width: thin; border-radius: var(--radius-canvas-said); background: var(--canvas-accent-soft); white-space: pre-wrap; user-select: text; }
    .card { display: flex; align-items: center; gap: 8px; width: 100%; padding: 6px 8px; border: 1px solid var(--canvas-line); border-radius: var(--radius-9); background: transparent; text-align: left; cursor: pointer; }
    .card:hover { border-color: var(--canvas-accent); }
    .bar { position: relative; flex: 0 0 46px; height: 4px; overflow: hidden; border-radius: var(--radius-2); background: var(--canvas-line); }
    .bar::after { content: ''; position: absolute; inset: 0; width: 40%; border-radius: var(--radius-2); background: var(--canvas-accent); animation: slide 1.2s ease-in-out infinite; }
    @keyframes rise { from { opacity: 0; transform: translateY(6px); } }
    @keyframes beat { 0%, 100% { opacity: .35; transform: scale(.85); } 50% { opacity: 1; transform: scale(1); } }
    @keyframes slide { from { transform: translateX(-100%); } to { transform: translateX(250%); } }
    :host-context([data-motion=reduced]) { animation: none; }
    :host-context([data-motion=reduced]) .dot, :host-context([data-motion=reduced]) .bar::after { animation: none; }
  `];
  /** The request it was telling of, and how that ended, told for a moment. */
  #telling = '';
  #ended: { failed: boolean; error: string } | null = null;
  #endTimer?: ReturnType<typeof setTimeout>;
  /** Opened by hand over the making box of this card. */
  #openedFor = '';
  #leaveMoves?: () => void;
  readonly #sizes = new ResizeObserver(() => this.#lift());

  connectedCallback() { super.connectedCallback(); this.#leaveMoves = this.desk.followMoves(() => this.#lift()); this.#sizes.observe(this); }
  disconnectedCallback() { super.disconnectedCallback(); this.#leaveMoves?.(); this.#sizes.disconnect(); clearTimeout(this.#endTimer); }
  #sibling(tag: string) { return (this.getRootNode() as ShadowRoot).querySelector<HTMLElement>(tag); }
  protected firstUpdated() { const bar = this.#sibling('awiw-canvas-making-box'); if (bar) this.#sizes.observe(bar); }
  protected willUpdate() {
    const { asks, board } = this.desk.boards, now = runningOf(this.desk);
    if (now) { if (!this.desk.ai.providers) void this.desk.ai.load().then(() => this.requestUpdate()); this.#telling = now.id; this.#ended = null; }
    else if (this.#telling) {
      const last = asks.items.find(row => row.id === this.#telling), failed = last?.status === 'failed';
      this.#telling = ''; this.#ended = { failed, error: last?.error || '' };
      clearTimeout(this.#endTimer); this.#endTimer = setTimeout(() => { this.#ended = null; this.requestUpdate(); }, failed ? 30000 : 6000);
    }
    this.hidden = !board || !now && !board.state?.active && !this.#ended && !this.desk.talk.paused();
  }
  protected updated() { this.toggleAttribute('bad', Boolean(this.#ended?.failed) && !this.desk.board?.state?.active); this.#lift(); }

  /**
   * Never over the picked card's making box: it moves up above it, below the stages; with no room there it is tucked to its first
   * line, and moved up if that still meets.
   */
  #lift() {
    const { surface, picked } = this.desk, bar = this.#sibling('awiw-canvas-making-box'), stages = this.#sibling('awiw-canvas-stages');
    this.style.bottom = EDGE + surface.under + 'px'; this.removeAttribute('tucked');
    if (this.hidden || !bar || bar.hidden) return;
    const meets = () => this.offsetLeft < bar.offsetLeft + bar.offsetWidth && this.offsetLeft + this.offsetWidth > bar.offsetLeft && this.offsetTop < bar.offsetTop + bar.offsetHeight && this.offsetTop + this.offsetHeight > bar.offsetTop;
    const roof = stages?.offsetHeight ? stages.offsetTop + stages.offsetHeight + GAP : 12;
    const above = () => { if (bar.offsetTop - GAP - roof < this.offsetHeight) return false; this.style.bottom = surface.height - bar.offsetTop + GAP + 'px'; return true; };
    if (!meets() || above() || picked.has(this.#openedFor)) return;
    this.setAttribute('tucked', '');
    if (meets()) above();
  }
  #fold = () => {
    if (this.hasAttribute('tucked')) { this.#openedFor = [...this.desk.picked][0] || ''; this.folded = false; this.#lift(); } else this.folded = !this.folded;
  };
  #head(who: string, from = '') {
    const press = (cls: string, label: string, mark: string) => html`<button type="button" class="btn plain square ${cls}" title=${tr(label)} aria-label=${tr(label)} @click=${this.#fold}>${mark}</button>`;
    return html`<header><span class="dot ${from ? '' : 'still'}"></span><b class="cut">${who}</b><span class="clock">${from ? html`<awiw-canvas-since .from=${from}></awiw-canvas-since>` : ''}</span>${press('open', 'pulseFold', '–')}${press('shut', 'pulseOpen', '+')}</header>`;
  }
  #said(text = '') { return text.trim() ? html`<p class="said">${text.trim()}</p>` : ''; }
  #making({ active, queued }: BoardState, clock: boolean) {
    const { desk } = this, card = active && desk.view.card(active.nodeId);
    if (!card) return '';
    return html`<button type="button" class="card" @click=${() => { desk.pick([card.id]); desk.surface.reveal([card.id]); }}><span class="bar"></span><span class="grow cut">${tr(queued?.length ? 'pulseLine' : 'pulseCard', { title: desk.view.titleOf(card), waiting: queued?.length })}</span>${clock ? html`<span class="clock"><awiw-canvas-since .from=${active!.startedAt}></awiw-canvas-since></span>` : ''}</button>`;
  }
  /** A card the AI could not get right: used as it is, made another way it offered, or made again. */
  #stuck() {
    const { desk } = this, { talk } = desk, [card] = talk.stuck(), t = card?.title || '?';
    return card ? html`<div class="row"><button type="button" class="btn lead" @click=${() => desk.go(desk.pass(card.id))}>${tr('stuckUse', { t })}</button>
      ${desk.view.stuckWays(card, desk.boards.asks.items).map(({ how }, at) => html`<button type="button" class="btn" title=${how} @click=${() => desk.go(talk.tryAnother(card, how))}>${tr('stuckAnother', { n: at + 1 })}</button>`)}
      <button type="button" class="btn" @click=${() => desk.go(talk.redoCard(card))}>${tr('stuckRedo', { t })}</button></div>` : '';
  }
  render() {
    const { desk } = this, state = desk.board?.state || {}, item = desk.board && runningOf(desk);
    if (!desk.board) return '';
    if (item) return html`${this.#head(whoOf(desk, item), item.at)}<p class="step">${doingOf(item)}</p>${etaOf(item)}${this.#said(item.say)}${leaveOf(desk, item)}${this.#making(state, false)}`;
    if (state.active) return this.#making(state, true);
    const rest = desk.talk.paused();
    if (rest) return html`${this.#head(whoOf(desk, rest.item))}${this.#said(rest.item.say)}${this.#stuck()}${restOf(desk, rest)}`;
    return this.#ended ? html`<p>${this.#ended.failed ? tr('pulseFailed', { reason: this.#ended.error || tr('error') }) : tr('pulseDone')}</p>` : '';
  }
}
customElements.define('awiw-canvas-pulse', CanvasPulse);
