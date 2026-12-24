// What to put on the board: it opens where the ground was pressed, every card at the end of a thread of light, around one line to
// tell the AI. From a card's side only what goes with it stands there, and says what it would be.
import { css, html, nothing } from 'lit';
import type { Card, Kind } from '../../data/director-types.ts';
import { base, motionReduced } from '../../parts/base.ts';
import { readUiScale } from '../../../shared/ui-rect.js';
import { CANVAS_RECIPE_SETS, CANVAS_RECIPES } from '../../../shared/canvas-recipes.js';
import { artOf, artStyles } from './add-art.ts';
import { LINE, LOOKS, meant, placesFor, toward } from './add-places.ts';
import type { Look, Places } from './add-places.ts';
import { DIRECT_KINDS, roleFor, rolesOf, say } from './direct.ts';
import type { DirectKind } from './direct.ts';
import { DeskPart, deskStyles } from './part.ts';
import { TAKES } from './rules.ts';
import { bend, into, outOf } from './surface.ts';
import type { Bend, Point } from './surface.ts';
import { said, tr } from './words.ts';

/** One way to begin a kind of card. */
type Way = { label: string; tell: string; act: () => void };
type Item = { look: Look; name: string; tell: string; ways: Way[]; act: () => void; words: string };
const KINDS: Kind[] = ['character', 'image', 'video', 'text', 'audio'], ORDER: DirectKind[] = ['person', 'image', 'video', 'join', 'song', 'voice', 'sound'], ARROW = /^Arrow/;
const along = ([a, b, c, d]: Bend, t: number): Point => { const u = 1 - t, mix = (n: 0 | 1) => u ** 3 * a[n] + 3 * u * u * t * b[n] + 3 * u * t * t * c[n] + t ** 3 * d[n]; return [mix(0), mix(1)]; };

class CanvasAddMenu extends DeskPart {
  static properties = { hot: { state: true }, way: { state: true }, typed: { state: true } };
  /** The one pointed at (or reached with the keys), and which of its ways. */
  declare hot: number;
  declare way: number;
  declare typed: string;
  static styles = [base, deskStyles, artStyles, css`
    :host { --k: var(--add-k); position: absolute; z-index: var(--layer-canvas-menu); inset: 0; pointer-events: none; }
    canvas { position: absolute; inset: 0; width: 100%; height: 100%; }
    .all { position: absolute; width: 0; height: 0; }
    .line { position: absolute; left: calc(-215px * var(--k)); top: calc(-29px * var(--k)); display: flex; align-items: center; gap: calc(12px * var(--k)); width: calc(430px * var(--k)); height: calc(58px * var(--k)); padding: 0 calc(8px * var(--k)) 0 calc(22px * var(--k)); border-radius: var(--radius-pill); background: var(--canvas-panel); box-shadow: var(--shadow-add-line); pointer-events: auto; animation: middle .3s var(--ease-out); }
    .line input { flex: 1; min-width: 0; padding: 0; border: 0; outline: none; background: none; font-size: var(--font-size-add-line); }
    .line input::placeholder { color: var(--canvas-soft); opacity: 1; }
    .go { flex: none; height: calc(42px * var(--k)); padding: 0 calc(17px * var(--k)); border: 0; border-radius: var(--radius-pill); background: color-mix(in srgb, var(--canvas-accent) 12%, transparent); color: var(--canvas-soft); font-size: var(--font-size-add-way); font-weight: var(--weight-bold); white-space: nowrap; cursor: pointer; transition: background .25s, color .25s; }
    .typed .go, .go:hover { background: var(--canvas-accent); color: var(--canvas-on-accent); }
    .about { position: absolute; left: calc(-330px * var(--k)); top: calc(42px * var(--k)); width: calc(660px * var(--k)); color: var(--canvas-soft); font-size: var(--font-size-add-way); text-align: center; white-space: nowrap; }
    .about b { margin-right: .5em; color: var(--canvas-ink); }

    .item { position: absolute; left: calc(var(--x) * var(--k) * 1px); top: calc(var(--y) * var(--k) * 1px); color: var(--canvas-accent); transition: opacity .3s; animation: out .42s var(--ease-out) backwards; animation-delay: calc(20ms + var(--n) * 22ms); }
    .item[data-look=person] { color: var(--canvas-warm); }
    .item[data-look=join] { color: var(--canvas-ink); }
    .item:is([data-look=song], [data-look=audio]) { color: var(--canvas-music); }
    .item[data-look=voice] { color: var(--canvas-voice); }
    .item[data-look=sound] { color: var(--add-water); }
    .item:is([data-look=upload], [data-look=library], [data-look=text]) { color: var(--canvas-soft); }
    .item.on { z-index: var(--layer-canvas-1); }
    .item.off { opacity: .2; }
    .put { position: absolute; left: calc(var(--w) * var(--k) * -.5px); top: calc(var(--h) * var(--k) * -.5px); width: calc(var(--w) * var(--k) * 1px); padding: 0; border: 0; outline: none; background: none; color: inherit; cursor: pointer; pointer-events: auto; }
    .face { position: relative; display: block; height: calc(var(--h) * var(--k) * 1px); overflow: hidden; border-radius: var(--radius-add); background: var(--add-face); box-shadow: var(--shadow-add-card); transition: transform .35s var(--ease-out), box-shadow .35s; }
    .on .face { transform: scale(1.09); box-shadow: var(--shadow-add-lit); }
    .bring .face { border-radius: var(--radius-50pct); background: var(--add-light); box-shadow: none; }
    .name { position: relative; left: 50%; display: block; width: max-content; margin-top: calc(9px * var(--k)); color: var(--canvas-ink); font-size: var(--font-size-add-name); font-weight: var(--weight-bold); line-height: 1.3; text-align: center; transform: translateX(-50%); }
    .name small { display: block; margin-top: calc(2px * var(--k)); color: var(--canvas-soft); font-size: var(--font-size-add-small); font-weight: var(--weight-regular); }
    .ways { position: absolute; bottom: calc(var(--h) * var(--k) * .5px); display: flex; gap: calc(6px * var(--k)); width: max-content; padding: calc(14px * var(--k)); visibility: hidden; opacity: 0; pointer-events: auto; transform: translateX(-50%); transition: opacity .2s, visibility .2s; }
    .on .ways { visibility: visible; opacity: 1; }
    .ways button { height: calc(36px * var(--k)); padding: 0 calc(14px * var(--k)); border: 0; outline: none; border-radius: var(--radius-pill); background: var(--add-way); color: var(--canvas-ink); font-size: var(--font-size-add-way); font-weight: var(--weight-medium); white-space: nowrap; cursor: pointer; transform: translateY(calc(14px * var(--k))); transition: transform .4s var(--ease-out), background .2s; }
    .on .ways button { transform: none; }
    .ways button.at { background: currentColor; }
    .ways button.at span { color: var(--canvas-on-accent); }
    @keyframes middle { from { opacity: 0; transform: scale(.7); } }
    @keyframes out { from { opacity: 0; transform: translate(calc(var(--x) * var(--k) * -.7px), calc(var(--y) * var(--k) * -.7px)) scale(.3); } }
    :host-context([data-motion=reduced]) * { animation: none; transition: none; }
  `];
  #opened: unknown = null;
  #items: Item[] = [];
  #found: number[] = [];
  #places: Places = { k: 1, mid: [0, 0], at: [] };
  #born = 0;
  #frame = 0;
  #leaving = 0;
  constructor() { super(); this.hot = this.way = -1; this.typed = ''; }
  disconnectedCallback() { super.disconnectedCallback(); cancelAnimationFrame(this.#frame); clearTimeout(this.#leaving); this.#frame = 0; }

  protected willUpdate() {
    const { menu, board, surface } = this.desk;
    this.hidden = !menu || !board;
    if (menu !== this.#opened) { this.hot = this.way = -1; this.typed = ''; this.#born = performance.now(); }
    if (this.hidden) return;
    this.#items = this.#all();
    this.#places = placesFor(this.#items.map(row => row.look), menu!.screen, [surface.width, surface.free], menu!.from?.side);
    this.#found = meant(this.typed, this.#items); ((this.getRootNode() as ShadowRoot).host as HTMLElement).style.setProperty('--add-k', String(this.#places.k));
  }
  protected updated() {
    const { menu } = this.desk, fresh = menu !== this.#opened;
    this.#opened = menu;
    if (!menu) { cancelAnimationFrame(this.#frame); this.#frame = 0; return; }
    if (fresh) (this.renderRoot.querySelector<HTMLElement>('input') || this.renderRoot.querySelector<HTMLElement>('.put'))?.focus({ preventScroll: true });
    if (motionReduced()) this.#draw(0); else this.#frame ||= requestAnimationFrame(this.#step);
  }

  // --- what there is to put down --------------------------------------------
  /** From a card: only what can take it. Into a card: only what it takes. On empty ground: anything. */
  #all(): Item[] {
    const { desk } = this, from = desk.menu!.from, source = from ? desk.view.card(from.id) : undefined, out = from?.side === 'out', direct = Boolean(desk.board!.direct);
    const rows: { look: Look; role: string; act: () => void }[] = direct
      ? ORDER.flatMap(kind => { const card = DIRECT_KINDS[kind] as Card, role = !source || !out && kind === 'join' ? '' : out ? rolesOf(source, card)[0] : roleFor(desk.board!, card, source); return source && !role ? [] : [{ look: kind, role: out && kind === 'join' && role === 'song' ? 'bed' : role || '', act: () => void desk.addDirect(kind) }]; })
      : KINDS.filter(kind => !source || (out ? TAKES[kind].includes(source.kind) : TAKES[source.kind].includes(kind))).filter(kind => kind !== 'character' || !out)
        .map(kind => ({ look: kind === 'character' ? 'person' : kind, role: '', act: kind === 'character' ? this.#cast : () => void desk.addHere(kind) }));
    const media = !out && rows.some(row => !['person', 'join', 'text'].includes(row.look));
    const item = (look: Look, act: () => void, role = ''): Item => {
      const ways = this.#ways(look, act), name = tr('add_' + look);
      return { look, act, ways, name, tell: !role ? tr('addTell_' + look) : out ? tr('addOut_' + role) : say('role.' + role), words: [look, name, tr('addWords_' + look), ...ways.map(way => way.label)].join(' ') };
    };
    return [...rows.map(row => item(row.look, row.act, row.role)), ...(media ? [item('upload', () => desk.chooseFiles(desk.placeFor('image'), from)), item('library', () => desk.pickFrom('library'))] : [])];
  }
  #cast = () => { const { desk } = this, card = desk.addHere('character', { casting: true, prompt: '', pictures: [], w: 300 }); if (card) { desk.blank = card.id; desk.paint(); } };
  /** (Where cards are made by hand a person has a card of their own, so the pictures of a face and of a body are not offered.) */
  #ways(look: Look, act: () => void): Way[] {
    const { desk } = this, { direct } = desk.board!, blank: Way = { label: tr(look === 'person' ? 'addNew' : 'addBlank'), tell: tr('addTell_' + look), act };
    if (look === 'person' && desk.menu!.from?.side !== 'out') return [blank, { label: tr('addMine'), tell: tr('addTell_mine'), act: () => desk.pickFrom('character') }];
    if (desk.menu!.from) return [];
    if (look === 'image') return [blank, ...CANVAS_RECIPES.filter(row => !direct || !['face', 'upper'].includes(row.id)).map(row => ({ label: said(row.label), tell: said(row.tip), act: () => desk.addRecipe(row.id) }))];
    if (look === 'video') return [blank, ...CANVAS_RECIPE_SETS.map(set => ({ label: tr('addSet'), tell: said(set[direct ? 'byHand' : 'short']), act: () => desk.addRecipeSet(set.id) }))];
    return [];
  }

  // --- pointing and keys ----------------------------------------------------
  #point(hot: number, way = -1) { clearTimeout(this.#leaving); this.hot = hot; this.way = way; }
  /** (The way from a card to what opens above it is not straight: leaving waits a moment.) */
  #leave = () => { clearTimeout(this.#leaving); this.#leaving = window.setTimeout(() => { this.hot = this.way = -1; }, 160); };
  #type = (event: Event) => { this.typed = (event.target as HTMLInputElement).value; const found = meant(this.typed, this.#items); this.#point(found.length === 1 ? found[0] : -1); };
  #ask = () => {
    const { desk } = this, field = this.renderRoot.querySelector('input')!;
    if (field.value.trim()) desk.go(desk.talk.askNow(field.value, desk.menu!.at || desk.surface.centre())); else field.focus();
  };
  #keys = (event: KeyboardEvent) => {
    const { desk } = this, target = event.target as HTMLElement, typing = target instanceof HTMLInputElement, does = (act: () => void) => { event.preventDefault(); act(); };
    if (event.isComposing || event.keyCode === 229) return;
    if (event.key === 'Escape') return does(() => { desk.menu = null; desk.paint(); });
    if (typing && event.key === 'Enter') return does(this.#ask);
    if (!ARROW.test(event.key) || typing && this.typed && /Left|Right/.test(event.key)) return;
    const { at } = this.#places, puts = this.renderRoot.querySelectorAll<HTMLElement>('.put'), ways = this.renderRoot.querySelectorAll<HTMLElement>(`.item:nth-child(${this.hot + 1}) .ways button`);
    // On a card: up goes to its ways, and along them; down comes back.
    if (this.way >= 0) return does(() => { const next = this.way + ({ ArrowLeft: -1, ArrowRight: 1 }[event.key] || 0); if (event.key === 'ArrowDown') puts[this.hot].focus(); else ways[next]?.focus(); });
    if (!typing && event.key === 'ArrowUp' && ways.length) return does(() => ways[0].focus());
    const next = typing && event.key === 'ArrowDown' && this.#found.length ? this.#found[0] : toward(desk.menu!.from ? at : [...at, [0, 0]], typing ? [0, 0] : at[this.hot] || [0, 0], event.key);
    does(() => { if (next === at.length) this.renderRoot.querySelector('input')!.focus(); else if (next >= 0) puts[next].focus(); });
  };

  // --- the threads ----------------------------------------------------------
  #step = (now: number) => { this.#frame = requestAnimationFrame(this.#step); this.#draw(now); };
  /** Where a thread runs: from the line in the middle, or from the side of the card it was opened at. */
  #run(at: number): Bend {
    const { desk } = this, { surface } = desk, from = desk.menu!.from, card = from && desk.view.card(from.id), { k, mid } = this.#places, [px, py] = this.#places.at[at], [w, h] = LOOKS[this.#items[at].look];
    if (card) {
      const out = from!.side === 'out', [bx, by] = (out ? outOf : into)(surface.boxOf(card)), start = surface.toScreen(bx, by), end: Point = [mid[0] + (px - (out ? 1 : -1) * w / 2) * k, mid[1] + py * k];
      return out ? bend(start, end) : bend(end, start).reverse() as Bend;
    }
    const aside = Math.abs(px) > 300, way = Math.sign(aside ? px : py), [wide, tall] = LINE;
    if (aside) { const start: Point = [mid[0] + way * wide / 2 * k, mid[1]], end: Point = [mid[0] + (px - way * w / 2) * k, mid[1] + py * k], half = (start[0] + end[0]) / 2; return [start, [half, start[1]], [half, end[1]], end]; }
    // (Never through words: the one straight below begins under those that stand there, the upper ones end under their card's name.)
    const start: Point = [mid[0] + px * .85 * k, mid[1] + (way > 0 && Math.abs(px) < 150 ? 72 : way * tall / 2) * k], end: Point = [mid[0] + px * k, mid[1] + (py - way * (h / 2 + (way < 0 ? 36 : 0))) * k], half = (start[1] + end[1]) / 2;
    return [start, [start[0], half], [end[0], half], end];
  }
  #draw(now: number) {
    const canvas = this.renderRoot.querySelector('canvas'), { width, height } = this.desk.surface; if (!canvas || !this.desk.menu) return;
    const sharp = Math.min(2, devicePixelRatio * readUiScale(window)), size = [Math.round(width * sharp), Math.round(height * sharp)], pen = canvas.getContext('2d')!, { k } = this.#places, still = !now;
    if (canvas.width !== size[0] || canvas.height !== size[1]) [canvas.width, canvas.height] = size;
    pen.setTransform(sharp, 0, 0, sharp, 0, 0); pen.clearRect(0, 0, width, height); pen.lineCap = 'round';
    const grown = still ? 1 : 1 - (1 - Math.min(1, (now - this.#born) / 420)) ** 3, rows = this.renderRoot.querySelectorAll('.item');
    const line = (run: Bend, a: number, b: number, parts: number) => { pen.beginPath(); for (let i = 0; i <= parts; i += 1) { const [x, y] = along(run, a + (b - a) * i / parts); if (i) pen.lineTo(x, y); else pen.moveTo(x, y); } pen.stroke(); };
    rows.forEach((row, i) => {
      const run = this.#run(i), on = this.hot === i, off = !on && (this.hot >= 0 || row.classList.contains('off'));
      pen.strokeStyle = getComputedStyle(row).color; pen.globalAlpha = on ? .55 : off ? .07 : .24; pen.lineWidth = (on ? 1.6 : 1) * k; line(run, 0, grown, 24);
      if (still) return;
      const head = (now / (on ? 900 : 2600) + i * .23) % 1.3;
      for (let j = 0; j < 12; j += 1) { const s = head - j * .022; if (s < 0 || s > grown) continue; pen.globalAlpha = (on ? 1 : off ? .1 : .7) * (1 - j / 12); pen.lineWidth = (on ? 2.6 : 1.8) * k; line(run, s, Math.min(1, s + .022), 1); }
    });
    pen.globalAlpha = 1;
  }

  render() {
    const { menu, board } = this.desk;
    if (!menu || !board) return '';
    const { mid, at } = this.#places, items = this.#items, hot = items[this.hot], told = hot && (hot.ways[this.way] || { label: hot.name, tell: hot.tell }), role = Boolean(menu.from && board.direct);
    return html`<canvas aria-hidden="true"></canvas><div class="all ${this.typed.trim() ? 'typed' : ''}" role="group" aria-label=${tr('addTitle')} style="left:${mid[0]}px;top:${mid[1]}px" @keydown=${this.#keys}>
      ${items.map((item, i) => { const [w, h] = LOOKS[item.look], bring = item.look === 'upload' || item.look === 'library';
        return html`<div class="item ${bring ? 'bring' : ''} ${this.hot === i ? 'on' : ''} ${this.#found.length && !this.#found.includes(i) && this.hot !== i ? 'off' : ''}" data-look=${item.look} style="--x:${at[i][0]};--y:${at[i][1]};--w:${w};--h:${h};--n:${i}" @pointerleave=${this.#leave}>
          <button type="button" class="put" @click=${item.act} @pointerenter=${() => this.#point(i)} @focus=${() => this.#point(i)}><span class="face">${artOf(item.look)}</span><span class="name">${item.name}${role && !bring && item.tell !== item.name ? html`<small>${item.tell}</small>` : ''}</span></button>
          ${item.ways.length ? html`<div class="ways" @pointerenter=${() => this.#point(i, this.way)}>${item.ways.map((way, n) => html`<button type="button" class=${this.hot === i && this.way === n ? 'at' : ''} @click=${way.act} @pointerenter=${() => this.#point(i, n)} @focus=${() => this.#point(i, n)}><span>${way.label}</span></button>`)}</div>` : nothing}</div>`; })}
      ${menu.from ? '' : html`<div class="line" @pointerenter=${this.#leave}><input autocomplete="off" maxlength="4000" aria-label=${tr('startTitle')} placeholder=${tr('startTitle')} .value=${this.typed} @input=${this.#type} @focus=${() => { this.way = -1; }}><button type="button" class="go" @click=${this.#ask}>${tr('addAsk')} ↵</button></div>
        <p class="about" aria-live="polite">${told ? html`<b>${told.label}</b>${told.tell}` : tr('addIdle')}</p>`}</div>`;
  }
}
customElements.define('awiw-canvas-add-menu', CanvasAddMenu);
