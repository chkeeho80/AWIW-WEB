// The star as large as it is at home: the body it has in its corner (parts/star/body.ts) with its threads kept as fine, the sparks that run
// between it and what comes out of it, its flight to its place and its turning into another look.
import { motionReduced } from '../../parts/base.ts';
import { glowing, starBody, worn } from '../../parts/star/body.ts';
import type { Shown } from '../../parts/star/body.ts';
import type { Look } from '../../data/star-voice.ts';

type Spot = { x: number; y: number; s: number };
/** The page in units: where a unit's place is, and how large one is, in pixels. */
export type Stage = { w: number; h: number; u: number; ox: number; oy: number };
type Spark = { x: number; y: number; tx: number; ty: number; t: number; d: number; bend: number; r: number };
const WIDE = 360, HIGH = 220, FIRST = [126, 190, 255], LARGEST = 3.8;
const ease = (t: number) => t < .5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2, near = (from: number, to: number, by: number) => from + (to - from) * Math.min(1, by);
const colour = (look: Look | null) => look ? glowing(look).match(/\d+/g)!.map(Number) : FIRST;

/** What is drawn for a corner is too thick when it stands this large: lines half as wide, motes half as big. */
function fine(pen: CanvasRenderingContext2D) {
  const width = Object.getOwnPropertyDescriptor(CanvasRenderingContext2D.prototype, 'lineWidth')!, fill = pen.fillRect.bind(pen);
  Object.defineProperty(pen, 'lineWidth', { get: () => width.get!.call(pen), set: value => width.set!.call(pen, value * .5) });
  pen.fillRect = (x, y, w, h) => { if (w < 4 && w === h) fill(x + w * .22, y + h * .22, w * .56, h * .56); else fill(x, y, w, h); };
}

export class GreatStar {
  readonly #star: HTMLCanvasElement; readonly #air: HTMLCanvasElement; readonly #pen: CanvasRenderingContext2D; readonly #light: CanvasRenderingContext2D; readonly #draw: ReturnType<typeof starBody>; readonly #tell: (tone: string) => void;
  #stage: Stage = { w: 1, h: 1, u: 1, ox: 0, oy: 0 }; #seat: Spot = { x: 0, y: 0, s: 1 }; #at: Spot = { x: 0, y: 0, s: 1 };
  #flight?: { from: Spot; t: number; d: number; done: () => void }; #turn?: { t: number; ms: number; to: Look | null; lit: boolean }; #shown: Shown = { from: worn(), to: worn(), at: 1 };
  #sparks: Spark[] = []; #gaze = { x: 0, y: 0, tx: 0, ty: 0 }; #tone = colour(worn()); #own = Number(Boolean(worn())); #energy = 0; #flash = 0; #dream = 0; #time = .8; #last = 0; #frame = 0; #still = false;
  /** It is saying something, or thinking. */
  lively = false;
  /** Nobody is there to put its words together, or nobody needs it. */
  dreaming = false;

  constructor(star: HTMLCanvasElement, air: HTMLCanvasElement, tell: (tone: string) => void) {
    this.#star = star; this.#air = air; this.#tell = tell; this.#pen = star.getContext('2d')!; this.#light = air.getContext('2d')!; fine(this.#pen); this.#draw = starBody(this.#pen, () => this.#shown); this.#frame = requestAnimationFrame(this.#tick);
  }
  stop() { cancelAnimationFrame(this.#frame); this.#flight?.done(); }
  get shown() { return this.#turn ? this.#turn.to : this.#shown.to; }
  fit(stage: Stage, seat: Spot) {
    const k = Math.min(LARGEST, seat.s * stage.u * Math.min(2, devicePixelRatio)), { style } = this.#star; this.#stage = stage; this.#seat = seat; if (!this.#flight) this.#at = { ...seat };
    this.#star.width = Math.round(WIDE * k); this.#star.height = Math.round(HIGH * k); this.#pen.setTransform(k, 0, 0, k, this.#star.width / 2, this.#star.height / 2); style.width = WIDE * seat.s * stage.u + 'px'; style.height = HIGH * seat.s * stage.u + 'px'; this.#air.width = stage.w; this.#air.height = stage.h; this.#still = false;
  }
  /** From where it was to its place. */
  fly(from: Spot, seconds: number) { if (motionReduced()) { this.#at = { ...this.#seat }; this.#still = false; return Promise.resolve(); } this.#at = { ...from }; return new Promise<void>(done => { this.#flight = { from, t: 0, d: seconds, done }; }); }
  become(to: Look | null, ms = 2900) {
    if (JSON.stringify(to) === JSON.stringify(this.shown)) return; this.#still = false;
    if (motionReduced()) { this.#shown = { from: to, to, at: 1 }; this.#turn = undefined; return; } this.#shown = { from: this.shown, to, at: 0 }; this.#turn = { t: 0, ms, to, lit: false };
  }
  flash(strength = 1, sparks = 0) {
    if (motionReduced()) return; this.#flash = strength; const { x, y } = this.#seat;
    for (let n = 0; n < sparks; n += 1) { const a = Math.random() * 6.28, r = 180 + Math.random() * 420; this.#sparks.push({ x, y, tx: x + Math.cos(a) * r, ty: y + Math.sin(a) * r, t: -Math.random() * .15, d: .8 + Math.random() * 1.1, bend: 0, r: .8 + Math.random() ** 3 * 3 }); }
  }
  /** Light runs from it into a place on the page (in units). */
  stream(x: number, y: number, w: number, h: number) {
    if (motionReduced()) return; const { x: sx, y: sy } = this.#at;
    for (let n = 0; n < 40; n += 1) { const a = Math.random() * 6.28, r = 60 + Math.random() * 120; this.#sparks.push({ x: sx + Math.cos(a) * r, y: sy + Math.sin(a) * r * .7, tx: x + Math.random() * w, ty: y + Math.random() * h, t: -Math.random() * .55, d: .8 + Math.random() * .7, bend: (Math.random() - .5) * 260, r: .8 + Math.random() ** 3 * 2.6 }); }
  }
  /** It looks there (in units). */
  look(x: number, y: number) { this.#gaze.tx = Math.tanh((x - this.#seat.x) / 620); this.#gaze.ty = Math.tanh((y - this.#seat.y) / 420); }

  #tick = (now: number) => {
    this.#frame = requestAnimationFrame(this.#tick); const still = motionReduced(); if (still && this.#still) return; this.#still = still; const dt = this.#last ? Math.min(50, now - this.#last) / 1000 : 0; this.#last = now;
    const gaze = this.#gaze, { u, ox, oy, w, h } = this.#stage, turn = this.#turn, flight = this.#flight; if (still) { gaze.x = gaze.y = 0; this.#sparks = []; this.#flash = 0; } else this.#time += dt * (1 - .35 * this.#dream);
    if (flight) {
      flight.t += dt / flight.d; const q = ease(Math.min(1, flight.t)), { from } = flight, seat = this.#seat; this.#at = { x: from.x + (seat.x - from.x) * q, y: from.y + (seat.y - from.y) * q - Math.sin(q * Math.PI) * 150, s: from.s + (seat.s - from.s) * q * q };
      if (flight.t >= 1) { this.#flight = undefined; this.#at = { ...seat }; flight.done(); }
    }
    if (turn) { turn.t += dt * 1000 / turn.ms; this.#shown.at = Math.min(1, turn.t); if (turn.t > .44 && !turn.lit) { turn.lit = true; this.flash(1, 90); } if (turn.t >= 1) { this.#shown = { from: turn.to, to: turn.to, at: 1 }; this.#turn = undefined; } }
    const want = turn && turn.t < .5 ? this.#shown.from : this.#shown.to, by = still ? 1 : dt; this.#tone = colour(want).map((value, n) => near(this.#tone[n], value, still ? 1 : by * 2)); this.#tell(`rgb(${this.#tone.map(Math.round).join()})`);
    this.#own = near(this.#own, Number(Boolean(want)), still ? 1 : by * 3); this.#energy = near(this.#energy, Number(this.lively), by * 4); this.#dream = near(this.#dream, Number(this.dreaming), still ? 1 : by * 1.5); this.#flash *= Math.exp(-dt * 3);
    if (!still) { gaze.x = near(gaze.x, gaze.tx, by * 3.2); gaze.y = near(gaze.y, gaze.ty, by * 3.2); }
    this.#draw(this.#time, this.#energy, gaze.x, gaze.y, 1, this.#dream, [.15, .1, 0, .1, .12 + this.#flash * .4, 0, .2], this.#flash);
    const at = this.#at, x = ox + (at.x + (flight ? 0 : gaze.x * 16)) * u, y = oy + (at.y + (still ? 0 : Math.sin(this.#time * .9) * 7) + gaze.y * 10) * u; this.#star.style.transform = `translate(${x}px,${y}px) translate(-50%,-50%) scale(${at.s / this.#seat.s * (1 - .17 * this.#own)})`;
    const air = this.#light, tone = `rgb(${this.#tone.map(Math.round).join()})`; air.clearRect(0, 0, w, h); air.globalCompositeOperation = 'lighter';
    this.#sparks = this.#sparks.filter(spark => {
      spark.t += dt / spark.d; if (spark.t < 0) return true; if (spark.t >= 1) return false; const q = 1 - (1 - spark.t) ** 2.4, px = ox + (spark.x + (spark.tx - spark.x) * q) * u, py = oy + (spark.y + (spark.ty - spark.y) * q + Math.sin(q * 3.14) * spark.bend) * u, r = spark.r * u * 5.2;
      const glow = air.createRadialGradient(px, py, 0, px, py, r); glow.addColorStop(0, '#fff'); glow.addColorStop(.35, tone); glow.addColorStop(1, 'transparent'); air.globalAlpha = Math.sin(Math.min(1, spark.t * 1.15) * 3.14) * .85; air.fillStyle = glow; air.fillRect(px - r, py - r, 2 * r, 2 * r); return true;
    });
  };
}
