// The line over the board: its name and the list of boards (with the bin beside it), whether it is saved, and the tools for the whole board.
import { css, html } from 'lit';
import { repeat } from 'lit/directives/repeat.js';
import type { TrashRow } from '../../data/director-board.ts';
import type { BoardRow } from '../../data/director-types.ts';
import { getLocale } from '../../../shared/i18n.js';
import { base } from '../../parts/base.ts';
import { ICON } from './icons.ts';
import { deskStyles, DeskPart } from './part.ts';
import { tr } from './words.ts';

const SORT_KEY = 'awiw.canvas.boardSort';
type Purge = { key: string; found: { files: number; left: number; own: number } };

export class CanvasTopBar extends DeskPart {
  static properties = { sort: { state: true }, find: { state: true }, bin: { state: true }, purging: { state: true } };
  declare sort: string;
  declare find: string;
  declare bin: boolean;
  /** Deleting for good asks once more on the same button, saying what goes. */
  declare purging: Purge | null;
  static styles = [base, deskStyles, css`
    :host { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 10px 16px; pointer-events: none; }
    /* Clear of the floating menu, where the menu floats. */
    @media (min-width: 721px) and (min-height: 860px) { :host { padding-left: 72px; } }
    .side { display: flex; align-items: center; gap: 8px; min-width: 0; pointer-events: auto; }
    .anchor { position: relative; }
    .name { max-width: 320px; height: 34px; padding: 0 12px; font-size: var(--font-size-14); font-weight: var(--weight-bold); }
    .soft { color: var(--canvas-soft); white-space: nowrap; }
    .hint { font-size: var(--font-size-12); }
    @media (max-width: 1500px) { .hint { display: none; } }
    .zoom { min-width: 44px; color: var(--canvas-soft); font-size: var(--font-size-12); text-align: center; font-variant-numeric: tabular-nums; }
    .story { padding: 4px 10px; border-radius: var(--radius-pill); background: color-mix(in srgb, var(--canvas-accent) 13%, transparent); color: var(--canvas-accent); font-size: var(--font-size-12); text-decoration: none; white-space: nowrap; }
    .meter { padding: 3px 9px; border-radius: var(--radius-8); background: var(--canvas-hover); color: var(--canvas-soft); font-size: var(--font-size-12); white-space: nowrap; }
    .meter.near, .bad { color: var(--canvas-bad); }
    .list { position: absolute; z-index: var(--layer-canvas-menu); left: 0; top: 40px; display: flex; flex-direction: column; gap: 2px; min-width: 300px; max-height: 60vh; padding: 8px; overflow: auto; }
    .bin { left: calc(100% + 8px); width: 420px; gap: 6px; }
    .list label, .tools { display: flex; gap: 8px; padding: 4px 6px; color: var(--canvas-soft); font-size: var(--font-size-12); }
    .list label { align-items: center; }
    .list label .input { flex: 1; }
    .tools { flex-direction: column; }
    .sort { display: inline-flex; align-self: flex-start; overflow: hidden; border: 1px solid var(--canvas-line); border-radius: var(--radius-8); }
    .sort button { height: 24px; padding: 0 9px; border: 0; background: none; color: var(--canvas-soft); font-size: var(--font-size-12); cursor: pointer; }
    .sort button[aria-pressed=true] { background: color-mix(in srgb, var(--canvas-accent) 10%, transparent); color: var(--canvas-accent); }
    hr { width: 100%; height: 1px; margin: 4px 0; border: 0; background: var(--canvas-line); }
    .item { justify-content: flex-start; gap: 10px; height: 36px; font-size: var(--font-size-14); }
    .board { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; }
    .board .open { display: block; min-width: 0; padding: 7px 10px 5px; border: 0; border-radius: var(--radius-9); background: none; text-align: left; cursor: pointer; }
    .board .open:hover { background: var(--canvas-hover); }
    .board .open[aria-current=true] { color: var(--canvas-accent); }
    .board b { display: block; font-size: var(--font-size-14); font-weight: var(--weight-regular); }
    small { display: block; color: var(--canvas-soft); font-size: var(--font-size-11); font-variant-numeric: tabular-nums; }
    .board .away { opacity: .45; }
    .board .away:hover { opacity: 1; }
    .gone { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; padding: 4px; border-radius: var(--radius-10); }
    .gone:hover { background: var(--canvas-hover); }
    .gone > div { flex: 1; min-width: 0; }
    .gone > small { flex-basis: 100%; color: var(--canvas-warn-ink); }
  `];
  constructor() {
    super(); this.find = ''; this.bin = false; this.purging = null;
    try { this.sort = localStorage.getItem(SORT_KEY) || 'edited'; } catch { this.sort = 'edited'; }
  }
  #leaveMoves?: () => void;
  connectedCallback() { super.connectedCallback(); this.#leaveMoves = this.desk.followMoves(() => this.requestUpdate()); }
  disconnectedCallback() { super.disconnectedCallback(); this.#leaveMoves?.(); }
  willUpdate() { if (!this.desk.boardsOpen) { this.bin = false; this.purging = null; } }

  // (The list is read again each time it is opened: a board may have been made somewhere else.)
  #open() {
    const { desk } = this;
    desk.boardsOpen = !desk.boardsOpen; desk.menu = null; this.find = ''; desk.paint();
    if (desk.boardsOpen) for (const read of [desk.boards.readList(), desk.boards.readTrash()]) void read.catch(() => {});
  }
  #sortBy(sort: string) { this.sort = sort; try { localStorage.setItem(SORT_KEY, sort); } catch { /* for now */ } }
  async #purge(row: TrashRow) {
    if (this.purging?.key !== row.key) { this.purging = { key: row.key, found: await this.desk.boards.countPurge(row.key) }; return; }
    this.purging = null;
    await this.desk.boards.purge(row.key);
  }
  #when(row: BoardRow) {
    const day = (iso: string | undefined, options: Intl.DateTimeFormatOptions) => Date.parse(iso || '') ? new Date(iso!).toLocaleString(getLocale(), options) : '–';
    return tr('boardWhen', { made: day(row.createdAt, { month: 'numeric', day: 'numeric' }), edited: day(row.updatedAt, { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }) });
  }
  #list() {
    const { desk } = this, { boards } = desk, board = desk.board, find = this.find.trim().toLowerCase(), key = this.sort === 'made' ? 'createdAt' : 'updatedAt', limit = board?.limits?.cards;
    const rows = boards.boards.filter(row => !find || row.name.toLowerCase().includes(find)).sort((a, b) => String(b[key] || b.updatedAt || '').localeCompare(String(a[key] || a.updatedAt || '')));
    return html`<div class="panel list">
      ${board ? html`<label><span>${tr('name')}</span><input class="input" .value=${board.name} maxlength="120" @input=${(event: Event) => boards.rename((event.target as HTMLInputElement).value)}></label>` : ''}
      ${limit ? html`<p class="note">${tr('meter', { cards: board!.nodes.length.toLocaleString(), limit: limit.toLocaleString() })}</p>` : ''}<hr>
      <div class="tools"><input class="input" .value=${this.find} placeholder=${tr('boardFind')} aria-label=${tr('boardFind')} @input=${(event: Event) => { this.find = (event.target as HTMLInputElement).value; }}>
        <span class="sort">${[['edited', 'boardSortEdited'], ['made', 'boardSortMade']].map(([value, label]) => html`<button type="button" aria-pressed=${this.sort === value} @click=${() => this.#sortBy(value)}>${tr(label)}</button>`)}</span></div>
      ${rows.length ? repeat(rows, row => row.id, row => html`<div class="board"><button type="button" class="open" aria-current=${row.id === board?.id} @click=${() => desk.go(desk.openBoard(row.id))}><b class="cut">${row.name}</b><small>${this.#when(row)}</small></button>
        <button type="button" class="btn plain square danger away" aria-label=${tr('trashBoard')} title=${tr('trashBoard')} @click=${() => desk.go(desk.putAway(row.id))}>${ICON.trash}</button></div>`) : html`<p class="note">${tr('boardFindNone')}</p>`}<hr>
      <button type="button" class="btn plain item" @click=${() => desk.go(desk.newBoard())}>${tr('newBoard')}</button>
      <button type="button" class="btn plain item ${this.bin ? 'on' : ''}" @click=${() => { this.bin = !this.bin; this.purging = null; if (this.bin) void boards.readTrash().catch(() => {}); }}>${ICON.trash}${tr('trash', { count: boards.trash.length })}</button>
    </div>${this.bin ? this.#trash() : ''}`;
  }
  #trash() {
    const { desk } = this, { trash } = desk.boards;
    return html`<div class="panel list bin"><b>${tr('trashTitle')}</b><p class="note">${tr('trashNote')}</p>${trash.length ? trash.map(row => { const sure = this.purging?.key === row.key;
      return html`<div class="gone"><div><p class="cut">${row.name || tr('canvas')}</p><small>${tr('trashRow', { when: row.removedAt ? new Date(row.removedAt).toLocaleString(getLocale()) : '', cards: row.cards })}</small></div>
        <button type="button" class="btn small" @click=${() => desk.go(desk.boards.bringBack(row.key))}>${tr('trashRestore')}</button><button type="button" class="btn small danger" @click=${() => desk.go(this.#purge(row))}>${tr(sure ? 'trashPurgeSure' : 'trashPurge')}</button>
        ${sure ? html`<small>${tr('trashPurgeWhat', this.purging!.found)}</small>` : ''}</div>`; }) : html`<p class="note">${tr('trashEmpty')}</p>`}</div>`;
  }
  #tools() {
    const { desk } = this, { board, surface } = desk, tool = (label: string, does: () => unknown, { title = '', cls = '', icon = '' as unknown } = {}) => html`<button type="button" class="btn ${cls}" aria-label=${title || label} title=${title} @click=${does}>${icon}${label}</button>`;
    if (!board || desk.planning) return ''; // (A plan has its own line below: short-bar.ts.)
    const count = desk.view.earlierTakes().length, shown = desk.takesShown, takes = desk.isArmed('takes'), files = desk.isArmed('files');
    return html`<span class="soft hint">${tr('hint')}</span>
      ${count ? tool(tr(shown ? 'takesHide' : 'takesShow', { count }), () => desk.go(desk.showTakes(!shown)), { title: tr('takesHint') }) : ''}
      ${count && shown ? tool(tr(takes ? 'takesClearSure' : 'takesClear', { count }), () => desk.go(desk.clearTakes()), { cls: takes ? 'warn' : '' }) : ''}
      ${tool(tr(files ? 'sweepSure' : 'sweepFiles'), () => desk.go(desk.sweepFiles()), { title: tr('sweepHint'), cls: files ? 'warn' : '' })}
      ${tool(desk.unused ? tr('tidyGo', desk.unused) : tr('tidy'), () => desk.go(desk.tidy()), { title: tr('tidyHint'), cls: desk.unused ? 'on' : '' })}
      ${desk.hasFilm() ? tool(tr('filmOpen'), () => { desk.film = true; desk.paint(); }, { cls: 'on' }) : ''}
      ${tool('↶', () => desk.undo(), { title: tr('undo') })}${tool(tr('fit'), () => desk.fit())}
      ${tool('−', () => surface.zoomAt(.8), { title: tr('zoomOut') })}<span class="zoom">${Math.round(surface.view.k * 100)}%</span>${tool('+', () => surface.zoomAt(1.25), { title: tr('zoomIn') })}
      ${tool(tr('assistant'), () => { if (desk.talk.box && !desk.talk.box.cardIds.length) { desk.talk.close(); desk.paint(); } else desk.talk.open([], board.nodes.length ? surface.centre() : [0, 0]); }, { icon: ICON.ai, cls: desk.talk.box ? 'on' : '' })}`;
  }
  render() {
    const { desk } = this, { board, boards } = desk, state = board?.state, cards = board?.nodes.length || 0, limit = board?.limits?.cards || 0;
    const status = boards.saveError ? tr('notSaved', { reason: boards.saveError }) : boards.error || (boards.loading ? tr('loading') : state?.active ? tr(state.queued?.length ? 'statusWaiting' : 'statusMaking', { waiting: state.queued?.length }) : '');
    return html`<div class="side"><div class="anchor"><button type="button" class="btn name" aria-expanded=${desk.boardsOpen} @click=${this.#open}><span class="cut">${board?.name || tr('canvas')}</span> ▾</button>${desk.boardsOpen ? this.#list() : ''}</div>
        ${board?.story ? html`<a class="story" href="#director/stories?story=${encodeURIComponent(board.story.storyId)}" title=${tr('storyLinkHint')}>${tr('storyLink')}</a>` : ''}
        <span class="soft ${boards.saveError || boards.error ? 'bad' : ''}" role="status">${status}</span>
        ${limit && cards >= limit * .7 ? html`<span class="meter ${cards >= limit * .9 ? 'near' : ''}" title=${tr('meterTitle', { limit: limit.toLocaleString() })}>${tr('meter', { cards: cards.toLocaleString(), limit: limit.toLocaleString() })}</span>` : ''}</div>
      <div class="side">${this.#tools()}</div>`;
  }
}
customElements.define('awiw-canvas-top-bar', CanvasTopBar);
declare global { interface HTMLElementTagNameMap { 'awiw-canvas-top-bar': CanvasTopBar } }
