// How the hand of an AI gets about (ai-hand.ts): one thing after another, what stands on the board first. The server lays cards and
// wires all at once; here they are shown as they are drawn. Unseen (another screen, less motion) everything is simply there.
import { motionReduced } from '../../parts/base.ts';
import type { Size } from '../../data/director-types.ts';
import type { CanvasAiHand } from './ai-hand.ts';
import { into, hold, outOf } from './surface.ts';
import type { Point } from './surface.ts';

type Trip = { from: Point; to: Point; began: number; ms: number; bow: number; each?: (share: number) => void; done: () => void };
type How = { ms?: number; bow?: number; each?: (share: number) => void };
/** All its drawing takes no longer than this; a card takes some 1 s of it, a wire .9 s. With too many, wires come with their cards. */
const LONGEST = 6500, CARD = 1000, WIRE = 900, FEWEST = .3;
const PATIENCE = 4000;
const COVERED = 'inset(0 100% 100% 0)', BARE = 'inset(0 0 0 0)';
const ease = (t: number) => t < .5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2;

export class Steps {
  readonly #hand: CanvasAiHand;
  /** Where its point is, on the board. */
  at: Point = [NaN, NaN];
  /** Drawing, or carrying something away: it does not talk meanwhile. */
  acting = false;
  sketching = false;
  #sketch: { from: Point; to: Point } | null = null;
  #trip: Trip | null = null;
  #busy = false;
  #frame = 0; #last = 0; #time = 0; #sway = 0; #tilt = 0; #seen: Point = [0, 0];
  #tag: Size = [0, 0];
  /** The pointer is on it: it keeps still and does not turn over, or it would slip from under the pointer as it grows. */
  #held = false;
  readonly #laid = new Set<string>();
  readonly #touched = new Set<string>();
  /** Cards not drawn yet, and those carried away. */
  readonly #covered = new Map<string, Animation>();
  readonly #carried: Animation[] = [];
  #todo: (() => Promise<void>)[] = [];
  #watched: string[] = [];
  #turn = 0;
  #since = 0;
  #stood = '';
  constructor(hand: CanvasAiHand) { this.#hand = hand; }

  get #desk() { return this.#hand.desk; }
  get #surface() { return this.#desk.surface; }
  get #still() { return motionReduced() || document.hidden || this.#hand.hidden || !this.#hand.isConnected; }
  get #unit() { return Math.max(.68, Math.min(this.#surface.width / 1920, this.#surface.height / 1080)); }
  #box(id: string) { const card = this.#desk.board && this.#desk.view.card(id); return card ? this.#surface.boxOf(card) : null; }
  #card(id: string) { return (this.#hand.getRootNode() as ShadowRoot | null)?.querySelector?.<HTMLElement>(`awiw-canvas-direct-card[data-id="${id}"]`) || null; }

  /** Its answer is known before the cards it speaks of are on the board: it waits for them, but not for ever (one may be gone again). */
  get early() {
    if (!(this.#hand.item.added || []).some(id => !this.#laid.has(id))) { this.#since = 0; return false; }
    if (!this.#since) { this.#since = performance.now(); setTimeout(() => this.#hand.requestUpdate(), PATIENCE + 50); }
    return performance.now() - this.#since < PATIENCE;
  }

  // --- what there is to do --------------------------------------------------
  /** The board or what is known of the request changed. */
  look() {
    const { item } = this.#hand;
    if (!this.#desk.board) return;
    if (Number.isNaN(this.at[0])) this.#begin();
    if (item.watching?.length) this.#watched = item.watching;
    this.#cover(); void this.#work(); this.moved();
  }
  #begin() {
    const { item } = this.#hand, box = item.cardIds.map(id => this.#box(id)).find(Boolean), { spot } = item;
    // What was there when it was first seen (the page opened in the middle of its work) is not drawn again.
    for (const id of item.added || []) this.#laid.add(id);
    this.at = box ? [box.x + box.w * .7, box.y + box.h * .6] : spot ? [spot.x, spot.y] : this.#surface.centre();
  }
  /** New cards are not seen before they are drawn, nor their wires. */
  #cover() {
    const { item } = this.#hand, desk = this.#desk, news = new Set<string>();
    for (const id of item.added || []) {
      const card = this.#laid.has(id) || this.#covered.has(id) ? null : this.#card(id);
      if (!card) continue;
      if (this.#still) { this.#laid.add(id); continue; }
      const cover = card.animate([{ clipPath: COVERED }, { clipPath: BARE }], { duration: 1000, fill: 'both' }); cover.pause(); cover.currentTime = 0;
      this.#covered.set(id, cover); news.add(id);
    }
    if (!news.size) return;
    for (const wire of desk.board!.wires) if (news.has(wire.from) || news.has(wire.to)) desk.unjoined.add(wire.id);
    desk.shift();
  }
  async #work() {
    if (this.#busy) return;
    this.#busy = true;
    try { while (await this.#next()); } finally { this.#busy = false; }
  }
  /** Does the first thing there is to do; false when there is none until something changes. */
  async #next(): Promise<boolean> {
    const { item } = this.#hand, desk = this.#desk, todo = this.#todo.shift();
    if (todo) { await this.#act(todo); return true; }
    if (!desk.board || this.#still) { this.#uncover(); return Boolean(desk.board) && ['done', 'failed', 'stopped'].includes(item.status) && !this.#hand.hidden && this.#ends(); }
    if (this.#covered.size) { await this.#act(() => this.#lay()); return true; }
    const changed = (item.changed || []).map(row => row.id).filter(id => !this.#touched.has(id) && !this.#laid.has(id) && this.#box(id));
    for (const [n, id] of changed.entries()) { this.#touched.add(id); const box = this.#box(id); if (n < 6 && box) await this.#to([box.x + box.w * .6, box.y + box.h * .5]); }
    if (changed.length) return true;
    const { status } = item, active = desk.board.state?.active?.nodeId || '';
    if (status === 'waiting') return this.#stand('ask', (item.wants || []).map(row => row.id || ''), .72, .62);
    if (status === 'making') return this.#stand('by', this.#watched.includes(active) ? [active] : [...this.#watched].reverse(), 1, .3);
    if (status === 'looking') { this.#stood = ''; const id = this.#watched[this.#turn++ % (this.#watched.length || 1)], box = id && this.#box(id); if (!box) return false; for (const [x, y, ms] of [[.26, .6, 0], [.74, .42, 1500]]) await this.#to([box.x + box.w * x, box.y + box.h * y], { bow: .25, ...(ms ? { ms } : {}) }); return true; }
    if (['thinking', 'checking', 'stuck'].includes(status)) return false;
    return this.#ends();
  }
  #ends() { const { item } = this.#hand; return this.#stand('end', [...item.made || [], ...item.added || []].reverse(), .9, .9, true); }
  /** Goes to the first of these cards that is there, once for each reason to. */
  async #stand(why: string, ids: string[], right: number, down: number, clear = false) {
    const id = ids.find(id => this.#box(id)), box = id && this.#box(id), where = why + id;
    if (!box || this.#stood === where) return false;
    this.#stood = where;
    if (clear) { await this.#to(this.#beside(box)); return true; }
    // (Beside what is being made, unless something stands there already.)
    const aside = 34 / this.#surface.view.k, free = right < 1 || ![...this.#surface.boxes().values()].some(row => row.x < box.x + box.w + 8 * aside && row.x + row.w > box.x + box.w + aside && row.y < box.y + box.h && row.y + row.h > box.y);
    await this.#to([box.x + box.w * (free ? right : .8) + (right < 1 || !free ? 0 : aside), box.y + box.h * down]);
    return true;
  }
  /** Where its words cover no card, as near to this one as can be; with no such place on the screen, where they cover least. */
  #beside({ x, y, w, h }: { x: number; y: number; w: number; h: number }): Point {
    const surface = this.#surface, { width, height } = surface, u = this.#unit, [wide, high] = [440 * u, 350 * u], step = 40 * u, near = surface.toScreen(x + w, y + h * .4), foot = 34 * u;
    const cards = [...surface.boxes().values()].map(row => [...surface.toScreen(row.x, row.y), ...surface.toScreen(row.x + row.w, row.y + row.h)]);
    let best = Infinity, at: Point = near;
    for (let left = 110 * u; left < width - wide - 100 * u; left += step) for (let top = 90 * u; top < height - high - 20 * u; top += step) {
      const covers = cards.reduce((sum, [a, b, c, d]) => sum + Math.max(0, Math.min(c, left + wide) - Math.max(a, left)) * Math.max(0, Math.min(d + foot, top + high) - Math.max(b, top)), 0);
      const far = Math.hypot(left - near[0], top + high / 2 - near[1]), cost = covers * 10 + far; if (cost < best) { best = cost; at = [left - 24 * u, top - 28 * u]; }
    }
    return surface.toCanvas(at);
  }
  async #act(does: () => Promise<void>) { this.acting = true; this.#hand.requestUpdate(); try { await does(); } finally { this.acting = false; this.#hand.requestUpdate(); } }

  // --- drawing cards and their wires ----------------------------------------
  async #lay() {
    const desk = this.#desk, ids = [...this.#covered.keys()], mine = () => desk.board!.wires.filter(wire => desk.unjoined.has(wire.id) && [wire.from, wire.to].some(id => this.#laid.has(id)) && ![wire.from, wire.to].some(id => this.#covered.has(id)));
    const cards = ids.length * CARD, wires = desk.board!.wires.filter(wire => ids.includes(wire.from) || ids.includes(wire.to)).length * WIRE, joins = LONGEST / (cards + wires) > FEWEST, pace = Math.min(1, LONGEST / (cards + (joins ? wires : 0)));
    // (Heights are measured a moment after the cards are there.)
    await new Promise(done => setTimeout(done, this.#still ? 0 : 60));
    for (const id of ids) {
      const box = this.#box(id), cover = this.#covered.get(id);
      if (box && cover) {
        await this.#to([box.x, box.y], { ms: 430 * pace });
        this.#sketch = { from: [box.x, box.y], to: [box.x, box.y] }; this.sketching = true; this.#hand.requestUpdate();
        await this.#to([box.x + box.w, box.y + box.h], { ms: 540 * pace, bow: 0, each: share => { cover.currentTime = share * 1000; if (this.#sketch) this.#sketch.to = [box.x + box.w * share, box.y + box.h * share]; } });
        this.#sketch = null; this.sketching = false; this.#hand.requestUpdate();
      }
      cover?.cancel(); this.#covered.delete(id); this.#laid.add(id);
      if (desk.board) for (const wire of mine()) { if (joins) await this.#join(wire.from, wire.to, pace); desk.unjoined.delete(wire.id); }
      desk.shift();
    }
  }
  async #join(from: string, to: string, pace: number) {
    const desk = this.#desk, a = this.#box(from), b = this.#box(to); if (!a || !b) return;
    await this.#to(outOf(a), { ms: 380 * pace });
    if (desk.pulling) return;
    const pulling = desk.pulling = { from, side: 'out' as const, at: this.at, near: undefined as string | undefined };
    try { await this.#to(into(b), { ms: 500 * pace, bow: .08, each: share => { pulling.at = this.at; if (share > .9) pulling.near = to; desk.shift(); } }); } finally { desk.pulling = null; desk.shift(); }
  }
  #uncover() {
    if (!this.#covered.size) return;
    for (const [id, cover] of this.#covered) { cover.cancel(); this.#laid.add(id); }
    this.#covered.clear();
    const desk = this.#desk; for (const wire of desk.board?.wires || []) if (this.#laid.has(wire.from) || this.#laid.has(wire.to)) desk.unjoined.delete(wire.id);
    desk.shift();
  }
  /** What it may take away it takes off the screen itself; the server does it meanwhile. */
  carry() {
    const ids = (this.#hand.item.wants || []).filter(row => row.op === 'remove').map(row => row.id || '');
    if (this.#still || !ids.length) return;
    this.#todo.push(async () => {
      const { view, height } = this.#surface, up = -(this.at[1] - this.#surface.toCanvas([0, 0])[1]) - height * .3 / view.k, aside = 60 / view.k, desk = this.#desk;
      const gone = ids.flatMap(id => { const card = this.#card(id); return card ? [card.animate([{ transform: 'none', opacity: 1 }, { transform: `translate(${aside}px, ${up}px) rotate(9deg)`, opacity: 0 }], { duration: 1000, fill: 'both' })] : []; });
      for (const one of gone) one.pause();
      this.#carried.push(...gone); const loose = desk.board!.wires.filter(wire => ids.includes(wire.from) || ids.includes(wire.to)).map(wire => wire.id); for (const id of loose) desk.unjoined.add(id);
      desk.shift(); await this.#to([this.at[0] + aside, this.at[1] + up], { ms: 760, bow: 0, each: share => { for (const one of gone) one.currentTime = share * 1000; } });
      // It comes back into sight; what could not be taken away after all is there again.
      await this.#to(this.#surface.centre()); setTimeout(() => this.#putBack(loose), 6000);
    });
    void this.#work();
  }
  #putBack(wires: string[]) { const desk = this.#desk; for (const one of this.#carried.splice(0)) one.cancel(); for (const id of wires) desk.unjoined.delete(id); desk.shift(); }
  /** Not seen any more: what is left to draw is simply there. */
  finish() { const trip = this.#trip; if (trip) { this.#trip = null; this.at = trip.to; trip.each?.(1); trip.done(); } if (this.#still) this.#uncover(); }

  // --- moving ---------------------------------------------------------------
  /** Goes as a hand does: off quickly, a little bowed, slowing where it is to land. */
  #to(to: Point, { ms, bow = .12, each }: How = {}) {
    if (this.#still) { this.at = to; each?.(1); return Promise.resolve(); }
    const from = this.at, { k } = this.#surface.view, far = Math.hypot(to[0] - from[0], to[1] - from[1]);
    return new Promise<void>(done => { this.#trip = { from, to, began: performance.now(), ms: ms ?? Math.min(1100, 260 + far * k * .85), bow: (Math.random() < .5 ? -1 : 1) * bow, each, done }; this.moved(); });
  }
  sized(size: Size) { this.#tag = size; this.moved(); }
  held(on: boolean) { this.#held = on; this.moved(); }
  moved() { this.#frame ||= requestAnimationFrame(this.#step); }
  #step = (now: number) => {
    this.#frame = 0;
    if (!this.#hand.isConnected || this.#hand.hidden) return;
    const passed = hold((now - this.#last) / 1000, 0, .05), trip = this.#trip; this.#last = now;
    if (trip) {
      const part = Math.min(1, (now - trip.began) / Math.max(1, trip.ms)), share = ease(Math.max(0, part)), [ax, ay] = trip.from, dx = trip.to[0] - ax, dy = trip.to[1] - ay, off = Math.sin(Math.PI * share) * trip.bow;
      this.at = [ax + dx * share - dy * off, ay + dy * share + dx * off]; trip.each?.(share);
      if (part === 1) { this.#trip = null; trip.done(); }
    }
    const { status, quiet } = this.#hand.item, want = motionReduced() || this.#busy || this.#held || quiet ? 0 : ['thinking', 'checking'].includes(status) ? 1 : status === 'making' ? .45 : 0;
    if (!this.#held) { this.#time += passed; this.#sway += (want - this.#sway) * Math.min(1, passed * 3); }
    if (this.#draw(passed) || this.#trip || want || !this.#held && this.#sway > .01) this.moved();
  };
  /** Puts it where it is on the screen: at the edge, pointing there, when that is out of sight. True while it still turns. */
  #draw(passed: number) {
    const hand = this.#hand, { width, height } = this.#surface, unit = this.#unit, time = this.#time, sway = this.#sway * unit, root = hand.renderRoot.querySelector<HTMLElement>('.hand'); if (!root) return false;
    const [px, py] = this.#surface.toScreen(...this.at), sx = px + (Math.sin(time * 1.9) * 15 + Math.sin(time * 3.1) * 6) * sway, sy = py + Math.sin(time * 2.6 + 1) * 10 * sway;
    const x = hold(sx, 84 * unit, width - 46 * unit), y = hold(sy, 84 * unit, height - 60 * unit), edge = Math.hypot(sx - x, sy - y) > 1, room = (name: string, left: number) => hand.toggleAttribute(name, left < (hand.hasAttribute(name) ? 70 : 16) * unit);
    const right = width - x - 24 * unit - this.#tag[0], below = height - y - 28 * unit - this.#tag[1];
    if (!this.#held) { hand.toggleAttribute('edge', edge); room('left', right); room('up', below); }
    // (Grown past the edge while it is held, it is only moved in.)
    root.style.setProperty('--nudge', `${hand.hasAttribute('left') ? Math.max(0, 8 - x - 36 * unit + this.#tag[0]) : Math.min(0, right - 8)}px ${hand.hasAttribute('up') ? Math.max(0, 8 - y + 37 * unit + this.#tag[1]) : Math.min(0, below - 8)}px`);
    root.style.transform = `translate(${x}px, ${y}px)`;
    const speed = passed ? (x - this.#seen[0]) / passed : 0, want = edge ? Math.atan2(sy - y, sx - x) * 180 / Math.PI + 135 : motionReduced() ? 0 : hold(speed * .012, -16, 16); this.#seen = [x, y];
    this.#tilt += (want - this.#tilt) * (motionReduced() ? 1 : Math.min(1, passed * 9)); root.querySelector<SVGElement>('.arrow')!.style.transform = `rotate(${this.#tilt.toFixed(1)}deg)`;
    const sheet = this.#sketch && hand.renderRoot.querySelector<HTMLElement>('.sketch');
    if (sheet) { const [a, b] = this.#surface.toScreen(...this.#sketch!.from), [c, d] = this.#surface.toScreen(...this.#sketch!.to); sheet.style.transform = `translate(${a}px, ${b}px)`; sheet.style.width = c - a + 'px'; sheet.style.height = d - b + 'px'; }
    return Math.abs(want - this.#tilt) > .2;
  }
  /** Brings what it is at into the middle of the screen. */
  bring() {
    const surface = this.#surface, { x, y, k } = surface.view, to = [surface.width * .5 - this.at[0] * k, surface.height * .45 - this.at[1] * k], began = performance.now();
    if (motionReduced()) return surface.look(to[0], to[1]);
    const go = (now: number) => { const part = hold((now - began) / 700, 0, 1), share = 1 - (1 - part) ** 4; surface.look(x + (to[0] - x) * share, y + (to[1] - y) * share); if (part < 1 && this.#hand.isConnected) requestAnimationFrame(go); }; requestAnimationFrame(go);
  }
}
