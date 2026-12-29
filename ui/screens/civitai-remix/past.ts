import { motionReduced } from '../../parts/base.ts';
import { keptSmall, type PastRemix } from '../../data/remix.ts';
import { LENS, type LightTable, type Plate, type Texture } from './light-table.ts';

type Sheet = Plate & { tex: Texture | null; ar: number; asked: boolean };
type Work = { remix: PastRemix; card: Sheet; sources: Sheet[]; solid: number };
type Spot = Pick<Plate, 'x' | 'y' | 'w' | 'h'>;
type Goal = Partial<Plate> & { v: number };
/** What the finished page takes over when a remix is opened, and gives back when it is left. */
type Lifted = { card: Sheet; sources: Sheet[] };

/** The golden angle spreads any number of them evenly round the eye. */
const TURN = 2.39996, CENTRE = 3.75, DEPTH = 1.3, AREA = .2, GAP = .012, HANDFUL = 5;
/** How far off the page (which is 2 high) a picture is read, and how far off it is let go. */
const NEAR = 3, FAR = 4.5;
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
const KEYS = ['x', 'y', 'z', 'w', 'h', 'ry', 'a', 'lod'] as const;
const sheet = ({ width, height }: { width: number; height: number }): Sheet => ({ x: 0, y: -2.4, z: 6.4, w: .1, h: .1, ry: 0, a: 0, lod: 0, k: 0, warp: 0, tex: null, ar: width / height || 1, asked: false });
/** Where something in space is seen on the page. */
const onPage = ({ x, y, z, w, h }: Plate): Spot => ({ x: x * LENS / z, y: y * LENS / z, w: w * LENS / z, h: h * LENS / z });
const inside = (x: number, y: number, spot: Spot) => Math.abs(x - spot.x) < spot.w && Math.abs(y - spot.y) < spot.h;

/** The remixes made so far, hanging round the eye with the newest on top. The one pointed at comes forward, and the materials it
 *  was made of come out from behind it and lie along its edge. */
export class PastRing {
  asp = 1;
  private works: Work[] = [];
  private place: 'off' | 'on' | 'open' = 'off';
  private now = 0; private since = 0; private shown = 0;
  private spin = 0; private turn = 0; private climb = 0; private climbing = 0;
  private hot = -1; private pinned: Spot | null = null; private keyed = false;
  private mouse: [number, number] | null = null; private held: { x: number; y: number; far: boolean } | null = null;
  private dark: Texture;
  private readonly table: LightTable;
  private readonly pointed: (remix: PastRemix | null) => void;

  constructor(table: LightTable, pointed: (remix: PastRemix | null) => void) { this.table = table; this.pointed = pointed; this.dark = table.blank(1, [7, 8, 10]); }

  /** The remixes there are now, newest first; what hangs already stays where it is. */
  set(remixes: PastRemix[]) {
    const had = new Map(this.works.map(work => [work.remix.id, work]));
    this.works = remixes.map(remix => { const work = had.get(remix.id); had.delete(remix.id); return work ?? { remix, card: sheet(remix.image), sources: remix.materials.map(sheet), solid: 0 }; });
    for (const work of had.values()) this.strip(work);
    if (had.size) this.point(-1);
  }
  get count() { return this.works.length; }
  enter() { this.place = 'on'; this.mouse = null; this.since = this.now; this.spin = this.climb = this.climbing = 0; this.point(-1); this.works.forEach(({ card }, n) => { if (card.a < .01) { const { x, w, h } = this.hang(n); Object.assign(card, { x: x * 1.5, y: -2.4, z: 6.4, w, h, a: 0 }); } }); }
  leave() { this.place = 'off'; this.held = null; this.point(-1); }

  /** Hands the picture and its materials to the finished page. */
  lift(remix: PastRemix): Lifted {
    const { card, sources } = this.works.find(work => work.remix === remix)!, lifted = { card: { ...card }, sources: sources.map(source => ({ ...source })) };
    for (const one of [card, ...sources]) Object.assign(one, { tex: null, asked: false, a: 0 });
    this.place = 'open'; this.point(-1);
    return lifted;
  }
  /** Takes them back: it goes from where it stood to its place in front. */
  put(remix: PastRemix, { card, sources }: Lifted) {
    const at = this.works.findIndex(work => work.remix.id === remix.id), work = this.works[at];
    this.place = 'on'; this.since = this.now - 60; this.mouse = null;
    if (!work) { for (const { tex } of [card, ...sources]) if (tex) this.table.drop(tex); return; }
    this.strip(work);
    Object.assign(work.card, card, { asked: true }); sources.forEach((source, n) => Object.assign(work.sources[n]!, source, { asked: true }));
    this.bring(at, true);
  }

  // ---------- pointing ----------
  move(x: number, y: number, dx: number, dy: number, px: [number, number]) {
    this.mouse = [x, y]; this.keyed = false;
    const { held } = this;
    if (!held) return;
    if (!held.far && Math.hypot(px[0] - held.x, px[1] - held.y) > 6) { held.far = true; this.point(-1); }
    if (held.far) { this.spin += dx * .0024; this.turn = this.turn * .7 + dx * .0024 * 60 * .3; this.climb -= dy * .0016; }
  }
  away() { this.mouse = null; }
  press(x: number, y: number) { this.held = { x, y, far: false }; }
  /** The remix that was pressed, if it was not a drag. */
  release() { const pressed = !!this.held && !this.held.far; this.held = null; return pressed ? this.chosen : null; }
  wheel(by: number) { this.turn = clamp(this.turn + by * .0042, -3.2, 3.2); if (this.long) this.climbing = clamp(this.climbing + by * .006, -5, 5); this.point(-1); }
  /** From the keyboard: the next or the one before. */
  step(by: number) {
    const { count } = this; if (!count) return;
    const at = this.hot < 0 ? by > 0 ? 0 : count - 1 : (this.hot + by + count) % count;
    this.bring(at, false); this.keyed = true; this.point(at, { x: 0, y: .16, w: .3, h: .3 });
  }
  get chosen() { return this.works[this.hot]?.remix ?? null; }
  get cursor() { return this.held?.far ? 'grabbing' : this.hot >= 0 ? 'pointer' : 'grab'; }
  private bring(at: number, now: boolean) { this.spin = this.few ? 0 : -at * TURN; this.climb = clamp(at * this.gap - this.top, 0, this.long); if (now) this.turn = 0; }
  private point(at: number, spot: Spot | null = null) {
    this.pinned = spot;
    if (at === this.hot) return;
    this.hot = at; this.shown = this.now; this.pointed(this.chosen);
    const work = this.works[at]; if (work) work.remix.materials.forEach((material, n) => { void this.dress(work.sources[n]!, material.picture); });
  }
  private aim() {
    if (this.place !== 'on' || this.held || this.keyed || this.now - this.since < 1.1) return;
    if (!this.mouse) { this.point(-1); return; }
    const [mx, y] = this.mouse, x = mx * this.asp;
    if (this.hot >= 0) { const [left, right, bottom, top] = this.block(this.hot).box; if (x > left - .02 && x < right + .02 && y > bottom - .02 && y < top + .02 || inside(x, y, this.pinned!)) return; }
    let best = -1, depth = Infinity;
    this.works.forEach(({ card }, n) => { if (n !== this.hot && card.tex && card.a > (this.hot >= 0 ? .066 : .3) && card.z < depth && inside(x, y, onPage(card))) { best = n; depth = card.z; } });
    this.point(best, best < 0 ? null : onPage(this.works[best]!.card));
  }

  // ---------- pictures ----------
  private async dress(one: Sheet, url: string | null) {
    if (one.asked) return;
    one.asked = true;
    const tex = url && await this.table.load(url).catch(() => null) || this.table.blank(one.ar);
    if (!one.asked || one.tex) { this.table.drop(tex); return; }
    one.tex = tex; one.a = 0;
  }
  private strip({ card, sources }: Work) { for (const one of [card, ...sources]) { if (one.tex) this.table.drop(one.tex); Object.assign(one, { tex: null, asked: false }); } }

  // ---------- places ----------
  /** A handful hangs side by side in front instead of going round. */
  private get few() { return this.count <= HANDFUL; }
  private get gap() { return clamp(1.7 / this.count, .1, .17); }
  private get tall() { return (this.count - 1) * this.gap; }
  private get top() { return Math.min(this.tall / 2, .85); }
  /** What does not fit on the page, to be climbed down to. */
  private get long() { return this.few ? 0 : Math.max(0, this.tall - 1.7); }
  private hang(n: number) {
    const { few, now, count } = this, still = motionReduced(), sway = still ? 0 : 1;
    const angle = few ? (n - (count - 1) / 2) * .52 + Math.sin(now * .25) * .05 * sway + this.spin : n * TURN + this.spin, near = (Math.cos(angle) + 1) / 2, { ar } = this.works[n]!.card, w = Math.sqrt(AREA * ar);
    return { x: Math.sin(angle) * this.asp * 1.8, y: (few ? .12 : .34 + this.top - n * this.gap + this.climb) + Math.sin(now * .5 + n * 1.7) * .02 * sway, z: CENTRE - Math.cos(angle) * DEPTH, w, h: w / ar, ry: Math.sin(angle) * .55 * (Math.cos(angle) > 0 ? 1 : .4), near };
  }
  /** The one pointed at, large, with the materials along its edge exactly as long as it is. */
  private block(n: number) {
    const { card, sources } = this.works[n]!, { asp } = this, at = this.pinned!, lying = card.ar > 1.2, w = lying ? .66 : .435 * card.ar, h = w / card.ar;
    const sum = sources.reduce((all, { ar }) => all + (lying ? ar : 1 / ar), 0), thick = ((lying ? w : h) * 2 - GAP * (sources.length - 1)) / sum;
    const side = at.x > 0 ? -1 : 1, beside = lying ? 0 : thick + GAP, below = lying ? thick + GAP : 0, left = w + (side < 0 ? beside : 0), right = w + (side > 0 ? beside : 0);
    const x = clamp(at.x, -asp + .12 + left, asp - .12 - right), y = clamp(at.y, -.6 + h + below, .93 - h);
    let along = 0;
    const seats = sources.map(({ ar }): Spot => {
      const wide = lying ? thick * ar : thick, high = lying ? thick : thick / ar, from = along; along += (lying ? wide : high) + GAP;
      return lying ? { x: x - w + from + wide / 2, y: y - h - GAP - high / 2, w: wide / 2, h: high / 2 } : { x: x + side * (w + GAP + wide / 2), y: y + h - from - high / 2, w: wide / 2, h: high / 2 };
    });
    return { spot: { x, y, w, h }, seats, box: [x - left, x + right, y - h - below, y + h] as const };
  }

  // ---------- one frame ----------
  private ease(one: Sheet, goal: Goal, step: number) {
    const part = 1 - Math.exp(-step * goal.v), place = motionReduced() ? 1 : part;
    for (const key of KEYS) one[key] += ((goal[key] ?? (key === 'lod' || key === 'ry' ? 0 : one[key])) - one[key]) * (key === 'a' || key === 'lod' ? part : place);
  }
  frame(step: number) {
    this.now += step;
    const { now, place, hot } = this, on = place === 'on', still = motionReduced(), late = now - this.since;
    if (place === 'off' && !this.works.some(({ card }) => card.tex)) return;
    this.aim();
    // It turns by itself, stands still for whoever points at something, and keeps the push it was given.
    const calm = still || hot >= 0 || !on ? 0 : .07 + Math.max(0, 2.2 - late) * .9;
    if (this.few) { if (!this.held) this.spin *= Math.exp(-step * 2); this.turn = 0; }
    else { this.turn += (calm - this.turn) * (1 - Math.exp(-step * (hot >= 0 ? 7 : 1.7))); if (on && (hot < 0 || this.held?.far)) this.spin += this.turn * step; }
    this.climb += this.climbing * step; this.climbing *= Math.exp(-step * 4);
    this.climb += (clamp(this.climb, 0, this.long) - this.climb) * (1 - Math.exp(-step * 6));
    this.works.forEach((work, n) => {
      const { card, sources, remix } = work, spot = this.hang(n), off = Math.abs(spot.y), risen = late - Math.min(n, 30) * .055;
      if (on && off < NEAR) void this.dress(card, keptSmall(remix));
      if (card.tex && (place === 'off' && card.a < .004 || off > FAR && n !== hot)) this.strip(work);
      const lit = n === hot && on, { spot: front, seats } = lit ? this.block(n) : { spot: null, seats: [] };
      this.ease(card, !on ? { a: 0, z: place === 'off' ? card.z + .4 : card.z, v: 6 } : lit ? { ...front, z: LENS, a: 1, v: 9 } : risen < 0 && !still ? { a: 0, v: 60 }
        : { ...spot, a: (.42 + .58 * spot.near) * (hot >= 0 ? .22 : 1), lod: (1 - spot.near) * .8 + (hot >= 0 ? .8 : 0), v: risen < 1.4 ? 3.6 : 6 }, step);
      work.solid += ((on && (risen > .5 || still) ? 1 : 0) - work.solid) * (1 - Math.exp(-step * (on ? 3 : 9)));
      sources.forEach((source, at) => this.ease(source, lit && now > this.shown + .1 + at * .07 ? { ...seats[at]!, z: LENS, a: 1, v: 11 }
        : { x: card.x, y: card.y, z: card.z + .01, w: card.w * .5, h: card.h * .5, ry: card.ry, a: 0, v: 16 }, step));
    });
  }
  draw(mx: number, my: number) {
    const { table, works, hot } = this, front = works[hot];
    for (const { card, solid } of works.filter(({ card }, n) => n !== hot && card.tex && (card.a > .004)).sort((a, b) => b.card.z - a.card.z)) {
      const plate = { ...card, x: card.x - mx * .02 * card.z, y: card.y - my * .012 * card.z };
      // A dim picture is dark, not see-through.
      if (solid > .01) table.draw(this.dark, { ...plate, a: Math.max(card.a, solid) }, 0);
      table.draw(card.tex!, plate, 0);
    }
    for (const { sources } of works) for (const source of sources) if (source.tex && source.a > .02) table.draw(source.tex, source, 0);
    if (front?.card.tex) table.draw(front.card.tex, front.card, 0);
  }
}
