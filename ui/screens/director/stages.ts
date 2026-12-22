// The stages of a preset's work, once, under the top line: where the work stands and the one thing to do next.
import { css, html } from 'lit';
import type { StageStep } from './rules.ts';
import { base } from '../../parts/base.ts';
import { deskStyles, DeskPart } from './part.ts';
import { tr } from './words.ts';

export class CanvasStages extends DeskPart {
  static styles = [base, deskStyles, css`
    :host { display: flex; align-items: center; gap: 14px; padding: 6px 8px 6px 10px; border: 1px solid var(--canvas-line); border-radius: var(--radius-12); background: var(--canvas-panel); box-shadow: var(--shadow-canvas-float); white-space: nowrap; }
    div { display: flex; align-items: center; gap: 4px; }
    .step { display: inline-flex; align-items: center; gap: 6px; height: 28px; padding: 0 10px 0 6px; border: 0; border-radius: var(--radius-8); background: transparent; color: var(--canvas-soft); cursor: pointer; }
    .step:disabled { cursor: default; }
    .step:not(:disabled):hover, .now { background: var(--canvas-hover); }
    .step i { display: inline-grid; place-items: center; width: 18px; height: 18px; border: 1px solid var(--canvas-line); border-radius: var(--radius-50pct); font-size: var(--font-size-11); font-style: normal; }
    .done, .now, .step:not(:disabled):hover { color: var(--canvas-ink); }
    .done i { border-color: transparent; background: var(--canvas-done); color: var(--canvas-white); }
    .now { font-weight: var(--weight-bold); }
    .now i { border-color: transparent; background: var(--canvas-ink); color: var(--canvas-ground); }
    .stale { opacity: .75; }
    .stale i { color: var(--canvas-warn-ink); }
    .sep, .what { color: var(--canvas-soft); font-size: var(--font-size-12); }
    .acts { gap: 6px; }
  `];
  #go(row: StageStep) { this.desk.surface.showStage(this.desk.view.stepGroup(row.key)?.nodeIds || row.ids); this.desk.paint(); }
  #says(now?: StageStep) {
    if (!now) return tr('stepDone');
    if (now.key === 'voices') return tr('stepVoices');
    if (!now.group) return tr(this.desk.boards.asks.running.length ? 'stepAuto' : 'stepIdle');
    return tr(['pictures', 'places'].includes(now.key) ? 'stepPictures' : 'stepCards', { n: this.desk.view.stageTargets(now.group).length }) + (now.group.approved?.changed ? ' · ' + tr('groupChanged') : '');
  }
  render() {
    const { desk } = this, { view, talk } = desk, rows = desk.board ? view.steps() : [], at = rows.findIndex(row => row.current), now = rows[at];
    this.hidden = !rows.length;
    if (!rows.length) return '';
    const group = now?.key === 'voices' ? null : now?.group, armed = group && desk.isArmed('redo:' + group.id), redo = group && (now.key === 'pictures' || now.key === 'places' && !view.sceneLike());
    const count = group ? view.cards(group.nodeIds).filter(card => card.kind === 'image' && view.live(card)).length || group.nodeIds.length : 0;
    return html`<div>${rows.map((row, index) => {
      // A stage after the one waiting is not shown as done: what it made came from the earlier stage as it was.
      const stale = row.done && at >= 0 && index > at;
      return html`${index ? html`<span class="sep" aria-hidden="true">›</span>` : ''}<button type="button" class="step ${stale ? 'stale' : row.done ? 'done' : ''} ${row.current ? 'now' : ''}" ?disabled=${!row.group && !row.ids.length} title=${stale ? tr('stepStale') : ''} @click=${() => this.#go(row)}><i>${stale ? '↻' : row.done ? '✓' : index + 1}</i>${tr('step_' + row.key)}</button>`; })}</div>
      <span class="what">${this.#says(now)}</span>
      ${group ? html`<div class="acts"><button type="button" class="btn lead" @click=${() => desk.go(talk.approve(group))}>${tr('groupApprove')}</button>
        ${redo ? html`<button type="button" class="btn ${armed ? 'warn' : ''}" @click=${() => desk.go(talk.redo(group))}>${tr(armed ? 'groupRedoSure' : 'groupRedoAll', { n: count })}</button>` : ''}
        <button type="button" class="btn" @click=${() => talk.revise(group)}>${tr('groupRevise')}</button></div>` : ''}`;
  }
}
customElements.define('awiw-canvas-stages', CanvasStages);
declare global { interface HTMLElementTagNameMap { 'awiw-canvas-stages': CanvasStages } }
