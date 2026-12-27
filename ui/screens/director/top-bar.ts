// The line over the board: its name, which steps back to all the canvases (boards.ts), whether it is saved, and what is of use now.
import { css, html } from 'lit';
import { base } from '../../parts/base.ts';
import { deskStyles, DeskPart } from './part.ts';
import { tr } from './words.ts';

export class CanvasTopBar extends DeskPart {
  static styles = [base, deskStyles, css`
    :host { --f: max(.72px, var(--short)); display: flex; align-items: center; gap: calc(var(--f) * 14); height: calc(var(--f) * 84); padding: 0 calc(var(--f) * 56) 0 calc(var(--f) * 48); font-size: var(--font-size-far-tool); pointer-events: none; animation: come .4s var(--ease-short) both; }
    /* Clear of the floating menu, where the menu floats. */
    @media (min-width: 721px) and (min-height: 860px) { :host { padding-left: max(88px, calc(var(--f) * 104)); } }
    button { padding: 0; border: 0; background: none; cursor: pointer; pointer-events: auto; }
    .name { display: flex; align-items: center; gap: calc(var(--f) * 14); min-width: 0; height: calc(var(--f) * 48); font-size: var(--font-size-far-here); font-weight: var(--weight-bold); letter-spacing: -.01em; }
    .name span { max-width: calc(var(--f) * 620); }
    /* Four canvases side by side, which move apart. */
    i { display: grid; flex: none; grid-template-columns: repeat(2, 1fr); gap: calc(var(--f) * 3); width: calc(var(--f) * 20); transition: gap .4s var(--ease-short), width .4s var(--ease-short); }
    i b { height: calc(var(--f) * 7); border-radius: var(--radius-2); background: var(--canvas-soft); transition: background .2s; }
    .name:hover i { gap: calc(var(--f) * 6); width: calc(var(--f) * 24); } .name:hover i b { background: var(--canvas-accent); }
    em { flex: none; color: var(--canvas-accent); font-size: var(--font-size-far-bare); font-style: normal; font-weight: var(--weight-medium); opacity: 0; transform: translateX(calc(var(--f) * -8)); transition: opacity .3s, transform .3s var(--ease-short); }
    .name:hover em, .name:focus-visible em { opacity: 1; transform: none; }
    .state { color: var(--canvas-soft); font-size: var(--font-size-far-small); white-space: nowrap; } .bad { color: var(--canvas-bad); }
    .grow { flex: 1; }
    .t { flex: none; height: calc(var(--f) * 42); padding: 0 calc(var(--f) * 18); border-radius: var(--radius-pill); color: color-mix(in srgb, var(--canvas-ink) 82%, transparent); font-weight: var(--weight-bold); white-space: nowrap; transition: background .2s, color .2s; }
    .t:hover, .soft { background: var(--canvas-field); color: var(--canvas-ink); } .soft:hover { background: var(--canvas-field-lit); } .soft[aria-pressed=true] { color: var(--canvas-accent); }
    .now { animation: down .4s var(--ease-short) both; }
    @keyframes come { from { opacity: 0; } }
    @keyframes down { from { opacity: 0; transform: translateY(calc(var(--f) * -10)); } }
    :host-context([data-motion=reduced]) * { animation: none; transition: none; }
  `];
  protected boardMoved() { this.requestUpdate(); }
  #askAi = () => { const { talk, board, surface } = this.desk; if (talk.box && !talk.box.cardIds.length) { talk.close(); this.desk.paint(); } else talk.open([], board!.nodes.length ? surface.centre() : null); };
  #tools() {
    const { desk } = this, { board, boards } = desk, tool = (label: string, does: () => void, cls = '') => html`<button type="button" class="t ${cls}" @click=${does}>${label}</button>`;
    if (!board || desk.planning) return ''; // (A plan has its own line below: short-bar.ts.)
    return html`${boards.canUndo ? tool(tr('undo'), () => desk.undo(), 'now') : ''}${desk.astray ? tool(tr('fit'), () => desk.fit(), 'now') : ''}
      <button type="button" class="t soft" aria-pressed=${Boolean(desk.talk.box && !desk.talk.box.cardIds.length)} @click=${this.#askAi}>${tr('assistant')}</button>`;
  }
  render() {
    const { desk } = this, { board, boards } = desk, state = board?.state, cards = board?.nodes.length || 0, limit = board?.limits?.cards || 0, bad = boards.saveError || boards.error;
    const status = boards.saveError ? tr('notSaved', { reason: boards.saveError }) : boards.error || (boards.loading ? tr('loading') : state?.active ? tr(state.queued?.length ? 'statusWaiting' : 'statusMaking', { waiting: state.queued?.length }) : '');
    return html`<button type="button" class="name" ?disabled=${!board} @pointerenter=${() => { void desk.seeBoards().catch(() => {}); }} @click=${() => desk.go(desk.openBoards())}><i aria-hidden="true"><b></b><b></b><b></b><b></b></i><span class="cut">${board?.name || tr('canvas')}</span>${status ? '' : html`<em>${tr('boardsSee')}</em>`}</button>
      <span class="state ${bad ? 'bad' : ''}" role="status">${status}</span>
      ${limit && cards >= limit * .7 ? html`<span class="state ${cards >= limit * .9 ? 'bad' : ''}" title=${tr('meterTitle', { limit: limit.toLocaleString() })}>${tr('meter', { cards: cards.toLocaleString(), limit: limit.toLocaleString() })}</span>` : ''}<span class="grow"></span>${this.#tools()}`;
  }
}
customElements.define('awiw-canvas-top-bar', CanvasTopBar);
declare global { interface HTMLElementTagNameMap { 'awiw-canvas-top-bar': CanvasTopBar } }
