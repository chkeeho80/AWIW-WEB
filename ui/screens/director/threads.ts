// The lines as they are seen: thin, in the colours of the picture they come from, with light flowing along them from what a card is
// made of to the card. While a card is being made its lines open into strands; when it is done light runs on to what is made of it.
import { motionReduced } from '../../parts/base.ts';
import { readUiScale } from '../../../shared/ui-rect.js';
import type { Desk } from './desk.ts';
import { between, STRANDS } from './strands.ts';
import type { Bend, Point } from './surface.ts';
import type { Thread } from './wires.ts';

/** Where the lines run: the board, or a card opened over it. */
type Ground = Pick<Desk, 'board' | 'picked' | 'view' | 'film'> & { surface: Pick<Desk['surface'], 'width' | 'height' | 'view' | 'toCanvas'> };
/** `open`: 0 a thin line, 1 all its strands. `lag`: how far its middle trails behind cards being moved. */
type Moving = { open: number; lag: Point; speed: Point; middle: Point; phase: number; pulse?: { at: number; wait: number; back: boolean } };
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const along = ([a, b, c, d]: Point[], t: number): Point => { const u = 1 - t, p = u * u * u, q = 3 * u * u * t, r = 3 * u * t * t, s = t * t * t; return [p * a[0] + q * b[0] + r * c[0] + s * d[0], p * a[1] + q * b[1] + r * c[1] + s * d[1]]; };
const fresh = (): Moving => ({ open: 0, lag: [0, 0], speed: [0, 0], middle: [NaN, NaN], phase: Math.random() });

export class Threads {
  readonly #desk: Ground;
  readonly #under: HTMLCanvasElement;
  /** Above the cards: only the line in the hand. */
  readonly #over: HTMLCanvasElement;
  readonly #moving = new Map<string, Moving>();
  #threads: Thread[] = [];
  #drawn: Thread | null = null;
  /** Every line of the board, those of cards put away too. */
  #wires = new Set<string>();
  #board = ''; #picked = ''; 
  /** The cards being made that lines leave from. */
  #making = new Set<string>();
  #frame = 0; #last = 0; #time = 0; #stale = false; #held = false;
  constructor(desk: Ground, under: HTMLCanvasElement, over: HTMLCanvasElement) { this.#desk = desk; this.#under = under; this.#over = over; }
  stop() { cancelAnimationFrame(this.#frame); this.#frame = 0; }

  /** What there is to draw now. New lines, a newly picked card and a card just made set light going. */
  show(threads: Thread[], drawn: Thread | null) {
    const { board, picked, view } = this.#desk, same = this.#board === board!.id, only = picked.size === 1 ? [...picked][0] : '';
    if (!same) { this.#moving.clear(); this.#making.clear(); this.#picked = only; }
    this.#threads = threads; this.#drawn = drawn; this.#board = board!.id;
    const now = new Set(threads.map(row => row.id)), wires = new Set(board!.wires.map(wire => wire.id)), joined = threads.filter(row => !this.#wires.has(row.id));
    // Only a line just joined opens. Cards that were put away and come back, or many joined at once, bring hundreds: those are simply there.
    const opening = new Set(same && joined.length <= 12 ? joined.map(row => row.id) : []);
    this.#wires = wires;
    for (const id of this.#moving.keys()) if (!now.has(id) && id !== drawn?.id) this.#moving.delete(id);
    for (const { id } of threads) if (!this.#moving.has(id)) this.#moving.set(id, { ...fresh(), ...(opening.has(id) ? { open: .75, pulse: { at: 0, wait: 0, back: false } } : {}) });
    if (drawn && !this.#moving.has(drawn.id)) this.#moving.set(drawn.id, fresh());
    for (const { id, from } of threads) if (this.#making.has(from) && view.made(view.card(from))) this.#moving.get(id)!.pulse = { at: 0, wait: 0, back: false };
    this.#making = new Set(threads.filter(row => view.working(view.card(row.from))).map(row => row.from));
    if (only !== this.#picked) { this.#picked = only; if (only) this.#traceBack(only); }
    this.#stale = true;
    if (motionReduced() || !this.#shown) { this.stop(); this.#draw(); } else this.#frame ||= requestAnimationFrame(this.#step);
  }
  get #shown() { return !this.#desk.film && this.#desk.surface.width > 0; }
  /** What a picked card was made of: light runs back up its lines, and up theirs. */
  #traceBack(id: string) {
    const seen = new Set<Thread>();
    let level = new Set([id]);
    for (let wait = .05; level.size; wait += .42) {
      const rows = this.#threads.filter(row => level.has(row.to) && !seen.has(row));
      for (const row of rows) { seen.add(row); this.#moving.get(row.id)!.pulse = { at: 0, wait, back: true }; }
      level = new Set(rows.map(row => row.from));
    }
  }

  #step = (now: number) => {
    this.#frame = 0;
    if (motionReduced() || !this.#shown) return this.#draw();
    this.#frame = requestAnimationFrame(this.#step);
    // The light alone does not need more than sixty pictures a second.
    if (!this.#stale && now - this.#last < 15) return;
    const dt = between((now - this.#last) / 1000, 0, .05), active = this.#desk.board?.state?.active?.nodeId;
    this.#last = now; this.#time += dt;
    for (const row of this.#drawn ? [...this.#threads, this.#drawn] : this.#threads) this.#move(this.#moving.get(row.id)!, row, dt, row === this.#drawn ? row.from && row.to ? .55 : 0 : active === row.to ? 1 : 0);
    this.#draw();
  };
  #move(own: Moving, { run }: Thread, dt: number, want: number) {
    own.open += (want - own.open) * Math.min(1, dt * (want ? 5 : 3));
    if (Math.abs(want - own.open) < .004) own.open = want;
    const middle: Point = [(run[0][0] + run[3][0]) / 2, (run[0][1] + run[3][1]) / 2];
    for (const part of [0, 1]) {
      if (Number.isFinite(own.middle[part])) own.speed[part] -= (middle[part] - own.middle[part]) * 5;
      own.speed[part] += (-own.lag[part] * 170 - own.speed[part] * 13) * dt; own.lag[part] = between(own.lag[part] + own.speed[part] * dt, -120, 120);
    }
    own.middle = middle;
    const { pulse } = own;
    if (!pulse) return;
    if (pulse.wait > 0) pulse.wait -= dt; else pulse.at += dt / .75;
    if (pulse.at > 1.1) own.pulse = undefined;
  }

  #draw() {
    this.#stale = false;
    const { surface } = this.#desk, { x, y, k } = surface.view, sharp = Math.min(2, devicePixelRatio * readUiScale(window)), size = [Math.round(surface.width * sharp), Math.round(surface.height * sharp)];
    for (const canvas of [this.#under, this.#over]) {
      if (canvas === this.#over && !this.#drawn && !this.#held) continue;
      if (canvas.width !== size[0] || canvas.height !== size[1]) { [canvas.width, canvas.height] = size; canvas.style.width = surface.width + 'px'; canvas.style.height = surface.height + 'px'; }
      // The board is moved and zoomed as a whole: this undoes it, so that the lines are drawn as sharp as the screen is.
      canvas.style.transform = `scale(${1 / k}) translate(${-x}px, ${-y}px)`;
      const pen = canvas.getContext('2d')!;
      pen.setTransform(1, 0, 0, 1, 0, 0); pen.clearRect(0, 0, ...size as Point); pen.setTransform(k * sharp, 0, 0, k * sharp, x * sharp, y * sharp);
      const rows = canvas === this.#over ? this.#drawn ? [this.#drawn] : [] : this.#threads.filter(row => this.#inSight(row)), still = motionReduced(), active = this.#desk.board?.state?.active?.nodeId;
      for (const row of rows) { const own = this.#moving.get(row.id)!; if (still) { own.open = row.to === active ? 1 : 0; own.lag = [0, 0]; } this.#thread(pen, row, own, rows.length, still); }
    }
    this.#held = Boolean(this.#drawn);
  }
  #inSight({ run, startWide, endWide }: Thread) {
    const { surface } = this.#desk, wide = Math.max(startWide, endWide) / 2, [left, top] = surface.toCanvas([0, 0]), [right, bottom] = surface.toCanvas([surface.width, surface.height]), xs = run.map(at => at[0]), ys = run.map(at => at[1]);
    return Math.max(...xs) + wide > left && Math.min(...xs) - wide < right && Math.max(...ys) + wide > top && Math.min(...ys) - wide < bottom;
  }
  #thread(pen: CanvasRenderingContext2D, row: Thread, own: Moving, many: number, still: boolean) {
    const { k } = this.#desk.surface.view, px = 1 / k, { open, lag, pulse } = own, [a, b, c, d] = row.run, thin = (1 - open) ** 2;
    const [c1, c2, c3] = row.colours.three, colour = pen.createLinearGradient(a[0], a[1], d[0] + (a[0] === d[0] ? .01 : 0), row.down ? d[1] : a[1]);
    colour.addColorStop(0, c1); colour.addColorStop(.5, c2); colour.addColorStop(1, c3);
    const run: Point[] = [a, [b[0] + lag[0], b[1] + lag[1]], [c[0] + lag[0], c[1] + lag[1]], d], length = Math.hypot(d[0] - a[0], d[1] - a[1]) * 1.12 + 40;
    pen.globalCompositeOperation = 'lighter'; pen.strokeStyle = colour;
    if (thin > .01) {
      const trace = () => { pen.beginPath(); pen.moveTo(...run[0]); pen.bezierCurveTo(...run[1], ...run[2], ...run[3]); };
      trace(); pen.lineCap = 'round'; pen.globalAlpha = (row.hot ? .6 : row.faint ? .13 : .34) * thin; pen.lineWidth = 1.15 * px; pen.stroke();
      if (row.picked) { pen.globalCompositeOperation = 'source-over'; pen.strokeStyle = getComputedStyle(this.#under).color; pen.globalAlpha = 1; pen.lineWidth = 2.4 * px; pen.stroke(); pen.globalCompositeOperation = 'lighter'; pen.strokeStyle = colour; }
      if (!still) {
        // Seen from far the light is smaller, and drawn in fewer pieces when many lines are in sight.
        const size = px * between(k * 1.6, .45, 1), parts = Math.round(between(length * k / 12, 6, many > 60 ? 12 : 30));
        if (!row.faint) flow(pen, run, (this.#time * between(520 / length, .5, 1.6) * .16 + own.phase) % 1 * 1.5, .5, (row.hot ? 1 : .85) * thin, size, parts);
        if (pulse && pulse.wait <= 0) flow(pen, pulse.back ? [...run].reverse() : run, pulse.at * 1.4, .4, thin, size * 1.15, parts);
      }
    }
    if (open > .02) this.#strands(pen, row, own, length, px, still);
  }
  /** The line opened: a strand for every row of the source's picture, gathered on the way and spread over the target's. */
  #strands(pen: CanvasRenderingContext2D, row: Thread, { open, lag }: Moving, length: number, px: number, still: boolean) {
    const [a, b, c, d] = row.run, time = this.#time, { rows } = row.colours, seen = Math.min(1, open * 1.6);
    // No more of them than there is room for on the screen, nor than a card with many sources can take in; and never drawn quite together.
    const waist = Math.max(34, Math.min(26 * px, row.startWide * .6)), count = Math.round(between(Math.min(STRANDS * 5 / row.among, Math.max(row.startWide, row.endWide) / px / 5), 4, STRANDS));
    const across = (at: Point, by: number): Point => row.down ? [at[0] + by, at[1]] : [at[0], at[1] + by], shift = (from: Point, to: Point): Point => [(to[0] - from[0]) * open, (to[1] - from[1]) * open], first = shift(a, row.start), last = shift(d, row.end);
    // On a steep line the strands would close up to one thick one: they are set off along it as much as across.
    const steep = row.down ? 0 : between((d[1] - a[1]) / (Math.abs(d[0] - a[0]) + 1), -1.6, 1.6);
    const trace = (at: number): Bend => {
      const t = (at + .5) / count - .5, sway = still ? 0 : Math.sin(time * 1.5 + at * .55) * 9 * open, near = t * waist * open, lean = -t * 30 * open * steep;
      const p = across([a[0] + first[0], a[1] + first[1]], t * mix(1, row.startWide * .94, open)), q = across([b[0] + lag[0] + first[0] + lean, b[1] + lag[1] + first[1]], near + sway);
      const r = across([c[0] + lag[0] + last[0] + lean, c[1] + lag[1] + last[1]], near - sway), s = across([d[0] + last[0], d[1] + last[1]], t * mix(1, row.endWide * .94, open));
      return [p, q, r, s];
    };
    pen.strokeStyle = rows[STRANDS >> 1]; pen.globalAlpha = .1 * seen; pen.lineWidth = 46 * open; pieces(pen, trace(count / 2), 0, 1, 20);
    for (let at = 0; at < count; at += 1) {
      const run = trace(at);
      pen.strokeStyle = rows[Math.floor(at * STRANDS / count)]; pen.globalAlpha = .46 * seen; pen.lineWidth = Math.max(.9, .8 * px); pieces(pen, run, 0, 1, 20);
      if (still) continue;
// Lights run along each at its own pace, never in step.
      const gap = .43 + at % 4 * .06, gone = (time * (190 + at % 7 * 26) + at * 61) / length;
      pen.globalAlpha = open * .95; pen.lineWidth = Math.max(1.5, 1.2 * px);
      for (let from = gone % gap - gap; from < 1; from += gap) pieces(pen, run, Math.max(0, from), Math.min(1, from + .13), 4);
    }
  }
}

/** Part of a curve in short straight pieces: a long bent stroke is worked out over all the ground it spans, which took five times as long at 4K. */
function pieces(pen: CanvasRenderingContext2D, run: Point[], from: number, to: number, count: number) {
  if (to <= from) return;
  pen.lineCap = 'butt';
  let last = along(run, from);
  for (let piece = 1; piece <= count; piece += 1) { const next = along(run, from + (to - from) * piece / count); pen.beginPath(); pen.moveTo(...last); pen.lineTo(...next); pen.stroke(); last = next; }
}

/** One light on its way: bright in front, its tail fading. `head` 0..1 is where along the line its front is. */
function flow(pen: CanvasRenderingContext2D, run: Point[], head: number, tail: number, power: number, size: number, parts: number) {
  pen.lineCap = 'butt';
  for (let piece = 0; piece < parts; piece += 1) {
    const part = piece / parts, from = head - tail + tail * part, to = from + tail / parts * 1.04;
    if (to <= 0 || from >= 1) continue;
    const strength = part ** 1.7 * (1 - Math.max(0, part - .9) * 6) * between(Math.min(from * 9 + .3, (1 - from) * 9), 0, 1) * power;
    if (strength < .02) continue;
    pen.beginPath(); pen.moveTo(...along(run, between(from, 0, 1))); pen.lineTo(...along(run, between(to, 0, 1)));
    for (const [share, wide] of [[.13, 9], [.2, 4], [1, 1.7]]) { pen.globalAlpha = strength * share; pen.lineWidth = wide * size; pen.stroke(); }
  }
}
