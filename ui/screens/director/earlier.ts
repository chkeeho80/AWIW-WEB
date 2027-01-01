// Earlier pictures like what is being written in an opened card. They come up where its materials stand, each at the end of a thread that
// fades before it reaches the card; the one pointed at grows, says how it was made, and its threads run on to what it can be here.
import { css, html } from 'lit';
import { repeat } from 'lit/directives/repeat.js';
import { styleMap } from 'lit/directives/style-map.js';
import { EarlierWorks } from '../../data/image-assistance.ts';
import type { Earlier, Writing } from '../../data/image-assistance.ts';
import { assetUrl } from '../../data/director-board.ts';
import type { Card, Role, Settings } from '../../data/director-types.ts';
import { changeRole, kindOf, wireRole } from '../../../shared/canvas-direct.js';
import { logicalRect } from '../../../shared/ui-rect.js';
import { motionReduced } from '../../parts/base.ts';
import { absentText, countText, EARLIER_PAGE, earlierNotes, howMade, loadEarlier, noSettings, turnPage } from '../../parts/earlier-works.ts';
import type { EarlierShown } from '../../parts/earlier-works.ts';
import { modelTitle } from '../../parts/model-chooser/chooser.ts';
import type { Desk } from './desk.ts';
import { materials, MOST_LORAS, say } from './direct.ts';
import { fileStem } from './form.ts';
import { coloursIn } from './strands.ts';
import type { Colours } from './strands.ts';
import type { Bend, Box, Point } from './surface.ts';
import type { Thread } from './wires.ts';

/** What a picture can be here: the card itself, one of its materials, or only how it was made. */
type Use = 'use' | 'set' | 'base' | 'start' | 'ref';
type Shown = EarlierShown & { colours: Colours };
/** The card is looked up anew each time: a canvas read again has other objects for the same cards. */
type Said = { card: string; text: string; undo: (card: Card) => void; stands: (card: Card) => boolean };
type Host = { desk: Desk; card: () => Card; root: () => ShadowRoot; repaint: () => void; drawn: () => Promise<unknown>; /** Something else has the card. */ covered: () => boolean };
/** Where everything of the card stands: the frame, and where the pictures go. */
type Ground = { u: number; big: Box; pics: Box[]; foot: number; left: number; under: number; taken: boolean; height: number };
const EASE = 'cubic-bezier(.4, 0, .1, 1)', at = (x: number, y: number) => `left:${x}px;top:${y}px`;
const inside = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));

export class EarlierHere {
  readonly #host: Host;
  readonly #works: EarlierWorks;
  readonly #life: AbortController;
  #from: Earlier[] = []; #at = 0; #shown: Shown[] = []; #card = '';
  #on = ''; #pinned = false; #lit: Use | '' = ''; #busy = false; #turned = 0; #leave = 0; #said?: Said;
  constructor(host: Host) {
    this.#host = host; this.#life = new AbortController();
    const { storage, options } = host.desk; this.#works = new EarlierWorks(storage, options.fetcher || fetch, host.repaint, this.#life.signal);
  }
  stop() { this.#life.abort(); this.clear(); }
  clear() { clearTimeout(this.#leave); this.#works.clear(); this.#from = this.#shown = []; this.#on = this.#lit = ''; this.#pinned = false; }

  // --- what there is to show -------------------------------------------------
  get #writing(): Writing {
    const { desk, card } = this.#host, { id } = card(), board = desk.board!, now = () => desk.view.card(id);
    return { prompt: () => now()?.settings?.prompt || '', here: () => desk.board === board && desk.opened === id, busy: () => Boolean(desk.view.working(now()!)), environmentId: board.environmentId, canvas: board.id };
  }
  get #free() { return EARLIER_PAGE - materials(this.#host.desk.board!, this.#host.card()).length; }
  get #takes() { const { desk, card } = this.#host; return ['image', 'video'].includes(kindOf(card())) && !desk.view.holds(card()) && this.#free > 0; }
  /** The words changed: like ones are looked for when the writing pauses. */
  written() { if (this.#takes) this.#works.schedule(this.#writing); }
  before() {
    const card = this.#host.card(), { items } = this.#works;
    if (this.#card !== card.id) { this.#card = card.id; this.clear(); this.#said = undefined; return; }
    if (this.#shown.length && !this.#takes || !items.length && this.#from.length) return this.clear();
    if (items.length && items !== this.#from) { this.#from = items; void this.#show(0); }
  }
  async #show(from: number) {
    const all = this.#from, rows = await loadEarlier(all.slice(from, from + this.#free)); if (all !== this.#from) return;
    this.#at = from; this.#on = this.#lit = ''; this.#pinned = false; this.#shown = rows.map(row => ({ ...row, colours: coloursIn(row.image) })); this.#host.repaint();
  }
  get rows() { return this.#host.covered() ? [] : this.#shown.slice(0, this.#free); }
  /** The last page leaves places open: the button that turns stays under the hand. */
  get places() { return this.rows.length && Math.min(this.#free, this.#from.length); }
  get #now() { return this.rows.find(row => row.id === this.#on); }
  get hot() { return Boolean(this.#now); }
  /** One is held up by a press: a press elsewhere, or Esc, puts it back first. */
  get held() { return this.#pinned && this.hot; }
  back() { if (!this.hot) return false; clearTimeout(this.#leave); this.#on = this.#lit = ''; this.#pinned = false; this.#host.repaint(); return true; }
  #pick(id: string) { clearTimeout(this.#leave); if (this.#pinned || this.#on === id) return; this.#on = id; this.#host.repaint(); }
  #drop = () => { clearTimeout(this.#leave); if (!this.#pinned && !this.#busy) this.#leave = window.setTimeout(() => this.back(), 480); };
  #more = (by: number) => { if (this.#from.length > this.#free && !this.#busy) void this.#show(turnPage(this.#from.length, this.#at, by, this.#free)); };
  #wheel = { passive: false, handleEvent: (event: WheelEvent) => { event.preventDefault(); if (event.timeStamp - this.#turned < 420) return; this.#turned = event.timeStamp; this.#more(Math.sign(event.deltaY) || 1); } };

  // --- where it stands ---------------------------------------------------------
  /** The one pointed at, as large as the room beside the frame. */
  #grown(ground: Ground): Box {
    const { u, big, pics, left, height } = ground, row = this.#now!, box = pics[this.rows.indexOf(row)], w = Math.min(15.6 * u, big.x - left - 1.6 * u, 19 * u * row.ratio), h = w / row.ratio;
    return { x: left, y: inside(box.y + (box.h - h) / 2, 5 * u, Math.max(5 * u, height - h - 13 * u)), w, h };
  }
  /** What it can be in this card. */
  uses({ ready }: Pick<Earlier, 'ready'>): Use[] {
    const { desk, card } = this.#host, here = card(), board = desk.board!, bare = !materials(board, here).length, source = { kind: 'image' }, can = (role: Role) => wireRole({ id: '', role }, source, here, board.wires) === role;
    if (desk.view.holds(here)) return [];
    return kindOf(here) === 'video' ? [...can('start') ? ['start' as const] : [], 'ref'] : [...bare && !board.takes?.[here.id]?.length ? ['use' as const] : [], can('base') ? 'base' : 'ref', ...bare && ready ? ['set' as const] : []];
  }
  #ends({ u, big, under, height }: Ground): { use: Use; at: Point }[] {
    const x = big.x + Math.min(9.8 * u, big.w / 2), all = this.uses(this.#now!), uses = all.filter(use => use !== 'set'), rows: { use: Use; at: Point }[] = uses.map((use, index) => ({ use, at: [x, big.y + big.h * (uses.length > 1 ? .3 + .4 * index : .5)] }));
    if (all.includes('set')) rows.push({ use: 'set', at: [big.x + big.w * .69, Math.min(big.y + big.h + under + 5.6 * u, height - 2.4 * u)] });
    return rows;
  }
  /** Where the card says which model makes it. */
  get #model(): HTMLElement | null { return this.#host.root().querySelector('awiw-open-side')?.shadowRoot?.querySelector<HTMLElement>('.model') || null; }
  threads(ground: Ground): Thread[] {
    const { rows } = this, now = this.#now, { big, pics } = ground, id = this.#host.card().id;
    const thread = (key: string, run: Bend, { three, ...colours }: Colours, more: Partial<Thread> = {}): Thread => ({ id: 'earlier:' + key, from: id, to: '', run, down: false, faint: false, hot: false, picked: false, colours: { ...colours, three }, start: run[0], end: run[3], startWide: 0, endWide: 0, among: 1, ...more });
    if (!now) return rows.map((row, index) => {
      const box = pics[index], a: Point = [box.x + box.w, box.y + box.h / 2], d: Point = [big.x - 1, big.y + big.h * (index + 1) / (rows.length + 1)], pull = Math.max(40, (d[0] - a[0]) / 2), end = row.colours.lit.replace(')', ' / 0)');
      return thread(row.id, [a, [a[0] + pull, a[1]], [d[0] - pull, d[1]], d], { ...row.colours, three: [row.colours.lit, row.colours.lit, end] });
    });
    const box = this.#grown(ground), a: Point = [box.x + box.w / 2, box.y + box.h / 2], out = box.x + box.w, colours = { ...now.colours, three: [now.colours.lit, now.colours.lit, now.colours.lit] };
    return this.#ends(ground).flatMap(({ use, at: d }) => {
      const how = { hot: !this.#lit || this.#lit === use, faint: Boolean(this.#lit) && this.#lit !== use };
      if (use !== 'set') return [thread(now.id + use, [a, [out + 90, a[1] + (d[1] - a[1]) * .15], [out, d[1]], d], colours, how)];
      const row = this.#model && logicalRect(this.#model), own = logicalRect(this.#host.root().host), goal: Point = row ? [row.left - own.left - ground.u * .6, row.top - own.top + row.height / 2] : d, bend = (goal[0] - d[0]) * .5;
      return [thread(now.id + use, [[out, box.y + box.h * .85], [out + ground.u, d[1] - ground.u * 2], [out + ground.u * 3, d[1]], d], colours, how), thread(now.id + 'model', [d, [d[0] + bend * 1.5, d[1]], [goal[0] - bend * .7, goal[1]], goal], colours, how)];
    });
  }

  // --- the hands -----------------------------------------------------------------
  /** The same from the star, with how to take it back. */
  async useThere(use: Use, row: Earlier) {
    this.#said = undefined; await this.#take(use, row); const said = this.#said as Said | undefined; this.#said = undefined; if (!said) return;
    return { text: said.text, undo: () => { const card = this.#host.desk.view.card(said.card); if (card && said.stands(card)) this.#host.desk.edit(() => said.undo(card)); } };
  }
  async #take(use: Use, row: Earlier) {
    if (this.#busy) return; const { desk, card, repaint } = this.#host, writing = this.#writing;
    this.#busy = true; repaint();
    try {
      if (use === 'set') {
        const used = await this.#works.settings(writing, row, this.#life.signal); if (!writing.here()) return;
        if (!used) return desk.toast(noSettings());
        if (used.absent.length) desk.toast(absentText(used.absent));
        await this.#fly(row, this.#model); this.#settings(card(), used.settings); return;
      }
      // (Its real size is known before it takes its place.)
      const picture = new Image(); picture.src = assetUrl(row.id); await picture.decode(); if (!writing.here()) return;
      const holds = { assetId: row.id, size: [picture.naturalWidth, picture.naturalHeight] as [number, number] };
      if (use === 'use') { await this.#fly(row, this.#host.root().querySelector('.big')); this.#whole(card(), holds); } else await this.#material(card(), use, holds, row);
    } catch (error) { desk.report(error); } finally { this.#busy = false; repaint(); }
  }
  /** The card shows it as it is: nothing is made. */
  #whole(card: Card, holds: Pick<Card, 'assetId' | 'size'>) {
    const { desk } = this.#host, { size } = card; desk.edit(() => Object.assign(card, holds)); this.clear();
    this.#say(card, 'earlierUse', card => { delete card.assetId; if (size) card.size = size; else delete card.size; }, card => card.assetId === holds.assetId);
  }
  async #material(card: Card, role: 'base' | 'start' | 'ref', holds: Pick<Card, 'assetId' | 'size'>, row: Earlier) {
    const { desk, root, drawn } = this.#host, board = desk.board!, picture = this.#picture(row), from = picture && logicalRect(picture); let made: Card | null = null;
    desk.edit(() => {
      made = desk.add('image', desk.beside(card, 'in', 'image'), { from: { id: card.id, side: 'in' }, props: holds, keep: true });
      const wire = made && board.wires.find(wire => wire.from === made!.id); if (wire && wire.role !== role) changeRole(board.wires, wire, role, (id: string) => board.nodes.find(node => node.id === id)!);
    });
    if (!made) return; const { id } = made as Card; this.clear();
    this.#say(card, { base: 'earlierBase', start: 'earlierStart', ref: kindOf(card) === 'video' ? 'earlierRef' : 'earlierLook' }[role], () => { const now = desk.board!; now.nodes = now.nodes.filter(node => node.id !== id); now.wires = now.wires.filter(wire => wire.from !== id && wire.to !== id); }, card => desk.board!.wires.some(wire => wire.from === id && wire.to === card.id));
    await drawn(); const there = root().querySelector<HTMLElement>(`.mat[data-fly="${id}"]`); if (!there || !from || motionReduced()) return;
    const to = logicalRect(there); there.animate([{ translate: `${from.left - to.left}px ${from.top - to.top}px`, scale: String(from.width / to.width), transformOrigin: '0 0' }, { translate: '0 0', scale: '1', transformOrigin: '0 0' }], { duration: 560, easing: EASE });
  }
  /** The model and the values it was made with; the words, the shape and the seed stay. */
  #settings(card: Card, { generation, loras, ...own }: Pick<Settings, 'generation' | 'loras'>) {
    const { desk, root } = this.#host, before = card.settings || {}, next: Settings = { ...before, ...own, loras: loras?.slice(0, MOST_LORAS), generation: { ...generation, seed: before.generation?.seed } }, made = JSON.stringify([next.modelName, generation]);
    desk.edit(() => { card.settings = next; }); this.clear();
    const taken = Object.keys({ ...own, loras, generation }) as (keyof Settings)[];
    this.#say(card, 'earlierSet', card => { const values: Record<string, unknown> = { ...card.settings }; for (const key of taken) values[key] = before[key]; card.settings = values as Settings; }, card => { const { seed: _, ...rest } = card.settings?.generation || {}; return JSON.stringify([card.settings?.modelName, rest]) === made; });
    void this.#host.drawn().then(() => root().querySelector('awiw-open-side')?.light());
  }
  #say(card: Card, key: string, undo: Said['undo'], stands: Said['stands']) { this.#said = { card: card.id, text: say(key), undo, stands }; }
  #undo = () => { const said = this.#said, card = this.#host.card(); this.#said = undefined; if (said?.stands(card)) this.#host.desk.edit(() => said.undo(card)); this.#works.schedule(this.#writing); this.#host.repaint(); };
  #picture(row: Earlier) { return this.#host.root().querySelector<HTMLElement>(`.earlier[data-id="${CSS.escape(row.id)}"]`); }
  /** The picture itself goes to where it is used. */
  async #fly(row: Earlier, goal: HTMLElement | null) {
    const picture = this.#picture(row); if (!picture || !goal || motionReduced()) return;
    const a = logicalRect(picture), b = logicalRect(goal), small = !goal.matches('.big'), size = small ? b.height : 0; picture.style.zIndex = 'var(--layer-canvas-3)';
    await picture.animate([{}, { translate: `${b.left - a.left}px ${b.top - a.top}px`, width: (small ? size : b.width) + 'px', height: (small ? size : b.height) + 'px', opacity: small ? .2 : 1 }], { duration: 560, easing: EASE }).finished;
  }

  // --- what is seen -----------------------------------------------------------------
  #name({ base }: Earlier) { const list = this.#host.desk.boards.models.image, file = fileStem(base), found = list && [...list.mine, ...list.items].find(row => row.file && fileStem(row.file) === file); return found ? modelTitle(found) : file; }
  said(item: Earlier) { return { name: this.#name(item), how: howMade(item, files => files.map(fileStem)) }; }
  /** Faintly in the frame, while the end it hangs from is pointed at. */
  ghost() { const row = this.#now; return row && this.#lit && this.#lit !== 'set' ? html`<img class="ghost" src=${row.image.src} alt="">` : ''; }
  view(ground: Ground) {
    const { rows } = this, now = this.#now, { u, pics, foot, left } = ground, total = this.#from.length, more = total > this.#free, stays = () => clearTimeout(this.#leave);
    const grown = now && this.#grown(ground), notes = now && earlierNotes(kindOf(this.#host.card()) === 'video' ? { ...now, ready: true, missing: [], byName: false } : now), box = (row: Shown, index: number) => row === now ? grown! : pics[index];
    return html`${repeat(rows, row => row.id, (row, index) => { const { x, y, w, h } = box(row, index); return html`<button type="button" class="earlier ${row === now ? 'hot' : now ? 'dim' : ''}" data-id=${row.id} style=${styleMap({ left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px', '--turn': String(index), '--tint': row.colours.lit })}
        aria-label=${say('earlierOne', { name: this.#name(row) })} aria-pressed=${row === now && this.#pinned} @pointerenter=${() => this.#pick(row.id)} @pointerleave=${this.#drop} @focus=${() => this.#pick(row.id)} @wheel=${this.#wheel}
        @click=${() => { const was = this.#pinned && this.#on === row.id; this.#pinned = false; this.#pick(row.id); this.#pinned = !was; this.#host.repaint(); }}><img src=${row.image.src} alt="" draggable="false"></button>`; })}
      ${now ? html`<p class="how-made" style="${at(left, grown!.y + grown!.h + .8 * u)}" @pointerenter=${stays} @pointerleave=${this.#drop}><b>${this.#name(now)}</b>${howMade(now, files => files.map(fileStem))}${notes ? html`<br>${notes}` : ''}</p>
        ${this.#ends(ground).map(({ use, at: [x, y] }) => html`<button type="button" class="end" style="${at(x, y)};--tint:${now.colours.lit}" ?disabled=${this.#busy} @pointerenter=${() => { stays(); this.#lit = use; this.#host.repaint(); }} @pointerleave=${() => { this.#lit = ''; this.#host.repaint(); this.#drop(); }} @focus=${() => { this.#lit = use; this.#host.repaint(); }} @click=${() => this.#take(use, now)}>${say('earlierTo.' + use)}</button>`)}`
        : rows.length ? html`<button type="button" class="quiet earlier-count" style=${at(left, foot)} ?disabled=${!more} title=${more ? say('earlierNext') : ''} @wheel=${this.#wheel} @click=${() => this.#more(1)}>${countText(this.#at, rows.length, total)}</button>` : ''}`;
  }
  /** What was done with one, in a line under the frame. */
  line({ u, big, under, taken }: Ground) {
    const said = this.#said, card = this.#host.card(); if (!said || said.card !== card.id || !said.stands(card) || this.hot || this.#host.desk.view.working(card)) return '';
    return html`<p class="earlier-said" role="status" style="${at(big.x, big.y + big.h + under + (taken ? 9.8 : 1.2) * u)};width:${big.w}px">${said.text}<button type="button" @click=${this.#undo}>${say('earlierUndo')}</button></p>`;
  }
}

export const earlierStyles = css`
  .earlier { position: absolute; z-index: var(--layer-canvas-1); padding: 0; overflow: hidden; border-radius: var(--radius-open-field); opacity: .82; }
  .earlier img { display: block; width: 100%; height: 100%; object-fit: cover; }
  .all > .earlier { transition: left .5s var(--ease-out), top .5s var(--ease-out), width .5s var(--ease-out), height .5s var(--ease-out), opacity .35s; }
  .earlier.hot { z-index: var(--layer-canvas-2); opacity: 1; box-shadow: var(--shadow-open-menu); }
  .earlier.dim { opacity: .07; }
  .how-made { position: absolute; z-index: var(--layer-canvas-2); width: calc(var(--u) * 15.4); color: var(--canvas-soft); font-size: var(--font-size-open-note); line-height: 1.55; overflow-wrap: anywhere; }
  .how-made b { display: block; color: var(--canvas-ink); font-size: var(--font-size-open-text); font-weight: var(--weight-medium); }
  .end { position: absolute; z-index: var(--layer-canvas-2); height: calc(var(--u) * 2.65); padding: 0 calc(var(--u) * 1.2); transform: translate(-50%, -50%); border: 1px solid color-mix(in srgb, var(--tint) 55%, transparent); border-radius: var(--radius-pill); background: var(--canvas-card); font-weight: var(--weight-medium); white-space: nowrap; }
  .all > .end { transition: background .2s, color .2s; }
  .end:is(:hover, :focus-visible):not(:disabled) { background: var(--tint); color: var(--canvas-ground); }
  .earlier-count { position: absolute; }
  .earlier-count:disabled { cursor: default; }
  .earlier-said { position: absolute; color: var(--canvas-soft); text-align: center; }
  .earlier-said button { margin-left: calc(var(--u) * .8); color: var(--canvas-ink); font-weight: var(--weight-medium); }
  .earlier-said button:hover { color: var(--canvas-accent); }
  .big > img.ghost { opacity: .38; }
  .busy-with > :is(.add, .takes) { opacity: 0; pointer-events: none; }
  .busy-with .ask { opacity: 0; }
  @keyframes earlier-up { from { opacity: 0; translate: calc(var(--u) * -2.5) 0; } }
  @keyframes earlier-end { from { opacity: 0; scale: .9; } }
  @container style(--motion:full) {
    .earlier { animation: earlier-up .55s calc(.08s + var(--turn) * .14s) var(--ease-out) backwards; }
    :is(.end, .how-made, .ghost) { animation: earlier-end .35s .1s var(--ease-out) backwards; }
    .earlier-said, .earlier-count { animation: earlier-end .4s var(--ease-out) backwards; }
  }
  @container style(--motion:reduced) { .all > :is(.earlier, .end) { transition: none; } }
`;
