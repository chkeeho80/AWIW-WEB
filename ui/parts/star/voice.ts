// The star, speaking first. It comes out of its corner, its light settles into the letters of what it says, dust runs from the end of
// a line to the thing it means, and what can be answered stands under the words. What is said to it is written under them too, without a field
// around it, and rises into it. What is said and when is friend.ts; the talk itself is talk.ts.
import { css, html, LitElement, nothing } from 'lit';
import type { TemplateResult } from 'lit';
import { keyed } from 'lit/directives/keyed.js';
import { koEn } from '../../../shared/i18n.js';
import type { Look } from '../../data/star-voice.ts';
import { glowing, starBody, worn } from './body.ts';
import type { Shown as Showing } from './body.ts';
import { base, motionReduced } from '../base.ts';
import type { Field } from './host.ts';

type Point = { x: number; y: number };
export type Box = Point & { w: number; h: number };
export type Taken = { from: DOMRect; back: () => void };
export type Answer = { label: string; run: () => void; lively?: boolean; plain?: boolean; /** What it is about is shown on the screen while it is pointed at. */ point?: (on: boolean) => void };
/** What the person said, and the words of it that it keeps. */
type Mine = { text: string; hold?: string; lit?: boolean };
/** Something it did, with one press to take it back. Gold: it remembers it. */
type Note = { text: string; label: string; run: () => void; gold?: boolean };
/** The words in [ ] can be pointed at and pressed; each is told by the number of its line. */
type Keys = { look: (line: number) => void; leave: () => void; press: (line: number) => void };
/** The times it can tell of, the oldest first, as places on one path of light. */
type Times = { names: string[]; on: number; go: (at: number) => void; looks?: (Look | null)[]; /** Which of them are nights. */ nights?: boolean[] };
/** A picture it brings: `at` a place in it. */
/** `take`: it can be taken with the hand, or pressed; `spot` is where its middle stands then, and `held` that a hand has it. */
export type Shown = { src: string; box: Box; take?: { label: string; run: (event?: PointerEvent) => void }; spot?: Point & { z: number }; held?: boolean; /** Said under it while it is pointed at. */ day?: string; state: '' | 'on' | 'dim' | 'away' | 'far' | 'near' | 'off'; at: (x: number, y: number) => Point };
/** Where the star stands, how large, and how wide it speaks. */
export type Seat = Point & { r: number; w: number };
type Mote = { a: Point; b: Point; bow: number; from: number; ms: number; gold: boolean; size: number };
type Link = { a: Point; b: Point; under?: Box; from: number };
type Pair = { at: Point; from: Point; gold: boolean; turn: number; alone: boolean; since: number };
const WIDE = 1080, HIGH = 660, LETTER = 46, STOP = 190, BREATH = 620;
const MOODS = { calm: [0, 0, 0, 0, 0, 0, 0], seeking: [.8, .35, 0, 0, .3, 0, .35], looking: [.9, 0, 0, .4, 0, 0, 0], sure: [.2, 0, .3, 0, .4, .8, .3], warm: [.1, 0, 0, 0, .5, 0, .75], glad: [0, 0, 0, 0, .9, 0, .9], still: [0, 0, 0, .7, 0, 0, .3], against: [0, .4, 1, .6, .8, -.3, -.2] };
// (The edge of a picture that is only thought of is soft; a shadow root cannot declare that it moves.)
try { CSS.registerProperty({ name: '--star-edge', syntax: '<percentage>', inherits: false, initialValue: '145%' }); } catch { /* Declared before. */ }
const mix = (a: number, b: number, t: number) => a + (b - a) * t, ease = (t: number) => 1 - (1 - Math.min(1, Math.max(0, t))) ** 3, scatter = (n: number) => (Math.random() - .5) * n;

/** The parts of a line; the one in [ ] is what it is about. */
const parts = (line: string) => line.split(/(\[[^\]]+\])/).filter(Boolean).map(part => part.startsWith('[') ? { text: part.slice(1, -1), key: true } : { text: part, key: false });
const plain = (line: string) => line.replace(/[[\]]/g, '');

export class StarVoice extends LitElement {
  static properties = { lines: { state: true }, answers: { state: true }, hush: { state: true }, pictures: { state: true }, seat: { state: true }, night: { state: true }, keys: { state: true }, looked: { state: true }, times: { state: true }, sides: { state: true }, way: { state: true }, touch: { state: true }, mine: { state: true }, note: { state: true }, field: { state: true }, foot: { state: true }, back: { state: true }, asleep: { state: true }, tag: { state: true } };
  declare lines: string[]; declare answers: Answer[]; declare hush: Answer | null; declare pictures: Shown[]; declare seat: Seat;
  /** The greeting has the whole screen to itself; what it knows of the person stands on it, and it takes the presses. */
  declare night: '' | 'greet' | 'known' | 'taste' | 'game' | 'look' | 'days' | 'dream';
  /** It can be pressed and held, to see how it looked before. */
  declare touch: boolean;
  /** What each of the two likes, and both: a name and how many stand over it. */
  declare sides: { name: string; count: number; x: number }[] | null;
  /** It takes the other side of everything today. */
  declare way: boolean;
  declare keys: Keys | null; declare times: Times | null;
  /** The line whose words are pointed at. */
  declare looked: number;
  /** The picture that is pointed at, when it has a day to tell. */
  declare tag: Shown | null;
  declare mine: Mine | null; declare note: Note | null;
  /** Something can be said to it; what stands under the field with it. */
  declare field: ((text: string) => void) | null; declare foot: TemplateResult | null;
  /** The page stands far back, so that pictures can be seen; nobody is there to put anything into words. */
  declare back: boolean; declare asleep: boolean;
  /** What it was told goes round it, one small warm light for each. */
  #lights: number[] = [];
  taken!: Taken;
  #star = { x: 0, y: 0, r: .1 }; #home = { x: 0, y: 0, r: .1 }; #to = { x: 0, y: 0, r: .1 }; #speed = 420; #leaving?: () => void;
  #want = MOODS.calm; #shape = [...MOODS.calm]; #flash = 0; #busy = 0; #energy = 0; #clock = .8; #year = 0; #lean: Point = { x: 0, y: 0 }; #toward: Point = { x: 0, y: 0 };
  #frame = 0; #last = 0; #drawn = 0; #scale = 0; #draw?: ReturnType<typeof starBody>; #form?: Showing; #turned?: { since: number; ms: number }; #held = 0; #holding = false; #dressed?: Look | null; #small: { pen: CanvasRenderingContext2D; draw: ReturnType<typeof starBody>; look: Look | null }[] = []; #turn = 0; #motes: Mote[] = []; #links: Link[] = []; #pairs: Pair[] = []; #life = new AbortController();
  #tone = { look: '', gold: '', accent: '', dream: '' };
  constructor() { super(); this.lines = []; this.answers = []; this.hush = null; this.pictures = []; this.night = ''; this.keys = this.times = this.sides = null; this.way = this.touch = this.back = this.asleep = false; this.mine = this.note = this.field = this.foot = this.tag = null; this.looked = -1; this.seat = { x: 0, y: 0, r: .5, w: 440 }; }
  get unit() { return Math.min(this.offsetWidth / 1920, this.offsetHeight / 1080) || 1; }
  /** The layer is drawn in the page's own measure, which a large screen enlarges. */
  onLayer(box: DOMRect): Box { const page = this.getBoundingClientRect(), z = page.width / this.offsetWidth || 1; return { x: (box.x - page.x) / z, y: (box.y - page.y) / z, w: box.width / z, h: box.height / z }; }
  connectedCallback() {
    super.connectedCallback(); const { signal } = this.#life = new AbortController();
    window.addEventListener('pointermove', event => { const { x, y, w } = this.onLayer(new DOMRect(event.clientX, event.clientY, 1, 1)); if (w) this.#toward = { x: Math.tanh((x - this.#star.x) / 420), y: Math.tanh((y - this.#star.y) / 420) }; }, { signal });
    this.#frame = requestAnimationFrame(this.#tick);
  }
  disconnectedCallback() { super.disconnectedCallback(); cancelAnimationFrame(this.#frame); this.#life.abort(); }
  protected firstUpdated() {
    const style = getComputedStyle(this), tone = (name: string) => style.getPropertyValue(name).trim(), { x, y, w, h } = this.onLayer(this.taken.from);
    this.#tone = { look: tone('--star-look'), gold: tone('--star-gold'), accent: tone('--color-accent'), dream: tone('--star-dream') };
    this.#home = { x: x + w / 2, y: y + h / 2, r: w / (WIDE * this.unit) }; this.#star = { ...this.#home }; this.#to = { ...this.#home };
  }
  // --- what it looks like -------------------------------------------------------
  /** How it looks is shown here alone and only for now; for good is wear() (body.ts). */
  show(from: Look | null, to: Look | null, at: number) { this.#turned = undefined; this.#form = { from, to, at }; }
  /** Before their eyes. */
  become(to: Look | null, ms: number) { const from = this.#form ? this.#form.to : worn(); this.show(from, to, motionReduced() ? 1 : 0); this.#turned = { since: performance.now(), ms }; }
  get was() { return this.#form ? this.#form.from : worn(); }
  get still() { return motionReduced(); }
  #showing = (): Showing => this.#form ? { ...this.#form, held: this.#held } : { from: worn(), to: worn(), at: 1 };
  /** What it speaks with has the light of its body. */
  #dress(look: Look | null) {
    if (this.#dressed === look) return; this.#dressed = look; const { style } = this; for (const name of ['--star-look', '--star-lit']) if (look) style.setProperty(name, glowing(look)); else style.removeProperty(name);
    this.#tone.look = getComputedStyle(this).getPropertyValue('--star-look').trim();
  }
  // --- what it does -----------------------------------------------------------
  mood(mood: keyof typeof MOODS) { this.#want = MOODS[mood]; }
  go({ x, y, r }: { x: number; y: number; r: number }, ms = 420) { this.#to = { x, y, r }; this.#speed = ms; if (motionReduced()) this.#star = { x, y, r }; }
  sit(seat: Seat, ms = 520) { this.seat = seat; this.go(seat, ms); }
  get #letters() { return [...this.renderRoot.querySelectorAll<HTMLElement>('.said u')]; }
  /** Its light settles into one letter after another. False when it was interrupted. */
  async say(lines: string[], signal: AbortSignal, meant?: () => void, pace = 1) {
    this.quietly(); this.lines = lines; await this.updateComplete; const letters = this.#letters; this.#flash = .7;
    if (motionReduced()) { for (const letter of letters) letter.classList.add('in'); meant?.(); return !signal.aborted; }
    const last = letters.filter(letter => letter.closest('.key')).at(-1); let line = letters[0]?.closest('p');
    for (const letter of letters) {
      const now = letter.closest('p'); if (now !== line) { line = now; this.#busy = 0; await wait(BREATH * pace, signal); }
      if (signal.aborted) return false;
      this.#busy = .7; const box = this.onLayer(letter.getBoundingClientRect());
      this.spark(this.#star, { x: box.x + box.w / 2, y: box.y + box.h / 2, w: box.w, h: box.h * .5 }, 3, 460); setTimeout(() => letter.classList.add('in'), 400);
      if (letter === last) setTimeout(() => { if (!signal.aborted && this.lines === lines) meant?.(); }, 460);
      await wait((/[.,?!…]/.test(letter.textContent!) ? STOP : LETTER) * pace, signal);
    }
    this.#busy = 0; await wait(420, signal); return !signal.aborted;
  }
  /** The same light, quicker: a whole paragraph settles in about two seconds. */
  async pour(lines: string[], signal: AbortSignal, ms = 1900) {
    this.quietly(); this.lines = lines; await this.updateComplete; const letters = this.#letters; this.#flash = .8;
    if (motionReduced()) { for (const letter of letters) letter.classList.add('in'); return !signal.aborted; }
    this.#busy = .8;
    for (const [at, letter] of letters.entries()) setTimeout(() => {
      if (signal.aborted) return; const box = this.onLayer(letter.getBoundingClientRect());
      this.spark(this.#star, { x: box.x + box.w / 2, y: box.y + box.h / 2, w: box.w, h: box.h * .5 }, 2, 480); setTimeout(() => letter.classList.add('in'), 420);
    }, at / letters.length * ms);
    await wait(ms + 500, signal); this.#busy = 0; return !signal.aborted;
  }
  /** The words of a line fall apart. */
  async fall(line: number, signal: AbortSignal) {
    this.#links = []; for (const letter of this.#key(line)) { const { x, y } = this.onLayer(letter.getBoundingClientRect()); this.spark({ x, y }, { x: x + scatter(160), y: y + 230 * this.unit, w: 90, h: 60 }, 14, 1300); letter.classList.remove('in'); }
    if (!motionReduced()) await wait(700, signal);
  }
  /** Its light comes back from the words: they were right. */
  gladly(line: number) { const box = this.#key(line)[0]?.getBoundingClientRect(); if (box) { const { x, y, h } = this.onLayer(box); this.spark({ x, y: y + h / 2 }, { ...this.#star, w: 50, h: 30 }, 70, 800); } this.#flash = 1; }
  #key(line: number) { return this.#letters.filter(letter => letter.closest<HTMLElement>('.key')?.dataset.line === String(line)); }
  get line() { return this.renderRoot.querySelector<HTMLTextAreaElement>('.tell'); }
  /** What was written goes up into it and stays above its answer. */
  heard(text: string) {
    const { line } = this, box = line && this.onLayer(line.getBoundingClientRect()); if (box) this.spark({ x: box.x + box.w / 2, y: box.y + box.h / 2 }, { ...this.#star, w: 70, h: 40 }, 26, 620);
    this.quietly(); this.mine = { text }; this.#flash = .6;
  }
  /** The words it keeps light up, come loose as dust and stay with it as one small light. */
  async keep(hold: string | undefined, signal: AbortSignal) {
    if (hold && this.mine) {
      this.mine = { ...this.mine, hold }; await this.updateComplete; this.mine = { ...this.mine, lit: true }; await wait(motionReduced() ? 0 : 500, signal);
      const mark = this.renderRoot.querySelector('mark')?.getBoundingClientRect(); if (mark) { const { x, y, h } = this.onLayer(mark); this.spark({ x, y: y + h / 2 }, { ...this.#star, w: 30, h: 30 }, 70, 900, true); } await wait(motionReduced() ? 0 : 700, signal);
    }
    this.#lights.push(performance.now()); this.#flash = 1;
  }
  /** One of them leaves it. */
  lose() { if (this.#lights.pop()) this.spark(this.#star, { x: this.#star.x, y: this.#star.y + 300 * this.unit, w: 200, h: 60 }, 46, 1200, true); if (this.mine) this.mine = { text: this.mine.text }; }
  /** What was said goes back into the star. */
  quietly() {
    this.note = null; this.answers = []; this.hush = null; this.keys = null; this.looked = -1; this.#links = []; this.#string = undefined; this.#busy = 0; if (!this.lines.length) return;
    if (!motionReduced()) for (const letter of this.#letters) if (letter.classList.contains('in')) { const { x, y, h } = this.onLayer(letter.getBoundingClientRect()); this.spark({ x, y: y + h / 2 }, { ...this.#star, w: 60, h: 40 }, 2, 520); }
    this.lines = [];
  }
  spark(a: Point, b: Point & Partial<Box>, count: number, ms: number, gold = false) {
    if (motionReduced()) return; const now = performance.now();
    for (let at = 0; at < count; at += 1) this.#motes.push({ a: { x: a.x + scatter(40), y: a.y + scatter(26) }, b: { x: b.x + scatter(b.w || 8), y: b.y + scatter(b.h || 8) }, bow: scatter(130), from: now + at * 18, ms: ms * (.8 + Math.random() * .4), gold: gold || Math.random() < .2, size: .8 + Math.random() * 1.5 });
  }
  /** Dust from the end of the line with the key in it (so that it crosses no word) to the place that is meant. */
  link(b: Point, under?: Box, line?: number) {
    const letters = this.#letters, key = (line === undefined ? letters.filter(letter => letter.closest('.key')) : this.#key(line)).at(-1) || letters.at(-1); if (!key) return;
    const own = this.onLayer(key.getBoundingClientRect()), row = letters.map(letter => this.onLayer(letter.getBoundingClientRect())).filter(box => Math.abs(box.y - own.y) < own.h / 2), left = Math.min(...row.map(box => box.x)), right = Math.max(...row.map(box => box.x + box.w));
    this.#links.push({ a: { x: b.x < left ? left - 12 : right + 12, y: own.y + own.h / 2 }, b, under, from: performance.now() });
  }
  /** One thread of light from it through what belongs together, in this order. */
  string(points: Point[]) { this.#string = points.length ? { points, from: performance.now() } : undefined; }
  #string?: { points: Point[]; from: number };
  /** The words of one line are meant, and the rest stands back; -1: none. */
  look(line: number) { this.looked = line; this.#links = []; }
  async bring(src: string, box: Box, signal: AbortSignal, state: 'on' | 'far' = 'on') {
    const image = new Image(); image.src = src; try { await image.decode(); } catch { return; } if (signal.aborted) return;
    const ratio = image.naturalWidth / image.naturalHeight, w = Math.min(box.w, box.h * ratio), h = w / ratio, own = { x: box.x + (box.w - w) / 2, y: box.y + (box.h - h) / 2, w, h };
    const shown: Shown = { src, box: own, state: '', at: (x, y) => ({ x: own.x + own.w * x, y: own.y + own.h * y }) };
    this.pictures = [...this.pictures, shown]; await this.updateComplete; this.spark(this.#star, { ...shown.at(.5, .5), w: w * .9, h: h * .9 }, state === 'on' ? 90 : 40, 900);
    requestAnimationFrame(() => { if (shown.state === '') this.turn(shown, state); }); return shown;
  }
  /** Its middle goes to a place, `z` times its size. */
  put(shown: Shown, x: number, y: number, z = 1, held = false) { shown.spot = { x, y, z }; shown.held = held; shown.at = (u, v) => ({ x: x + (u - .5) * shown.box.w * z, y: y + (v - .5) * shown.box.h * z }); this.requestUpdate(); }
  get body(): Point { return this.#star; }
  /** The small picture is there at once; the whole one takes its place when it has come. */
  async sharpen(shown: Shown, src: string) { if (shown.src === src) return; const image = new Image(); image.src = src; try { await image.decode(); shown.src = src; this.requestUpdate(); } catch { /* The small one stays. */ } }
  turn(shown: Shown, state: Shown['state']) { shown.state = state; this.requestUpdate(); }
  /** Those that were shown go. */
  clear() { const gone = this.pictures; gone.forEach(shown => { shown.state = 'away'; }); this.requestUpdate(); setTimeout(() => { this.pictures = this.pictures.filter(shown => !gone.includes(shown)); }, motionReduced() ? 0 : 500); }
  /** Two lights go round what both liked, or each round its own. */
  agree(at: Point[]) { const now = performance.now(), together = at.length === 1; this.#pairs = [0, 1].map(who => ({ at: at[who] || at[0], from: who ? { x: this.seat.x, y: this.offsetHeight } : { ...this.#star }, gold: who === 1, turn: together ? who * Math.PI : 0, alone: !together, since: now })); }
  reply(answers: Answer[], hush: Answer | null) { this.answers = answers; this.hush = hush; }
  /** Back to its corner. `fast`: the person went on with something. */
  leave(fast = false) {
    this.quietly(); this.mine = this.field = this.foot = null; this.back = this.asleep = false; this.#lights = []; this.night = ''; this.times = this.sides = null; this.pictures.forEach(shown => { shown.state = 'away'; }); this.#pairs = []; this.mood('calm'); this.requestUpdate();
    if (motionReduced()) return Promise.resolve();
    this.go(this.#home, fast ? 110 : 420); return new Promise<void>(done => { this.#leaving = done; setTimeout(done, fast ? 420 : 1500); });
  }

  // --- the light -----------------------------------------------------------------
  #tick = (now: number) => {
    this.#frame = requestAnimationFrame(this.#tick); if (!this.hasUpdated || document.hidden) return;
    const dt = Math.min(60, now - this.#last), k = 1 - Math.exp(-dt / this.#speed * 1.6), star = this.#star, u = this.unit, still = motionReduced(); this.#last = now;
    for (const key of ['x', 'y', 'r'] as const) star[key] = mix(star[key], this.#to[key], k);
    if (this.#leaving && Math.hypot(star.x - this.#home.x, star.y - this.#home.y) < 3) this.#leaving();
    this.#body(now, u, still);
    const air = this.renderRoot.querySelector<HTMLCanvasElement>('.air')!, pen = air.getContext('2d')!, W = this.offsetWidth, H = this.offsetHeight, fine = Math.min(devicePixelRatio, 2560 / W);
    if (air.width !== Math.round(W * fine) || air.height !== Math.round(H * fine)) { air.width = Math.round(W * fine); air.height = Math.round(H * fine); }
    pen.setTransform(fine, 0, 0, fine, 0, 0); pen.clearRect(0, 0, W, H); pen.globalCompositeOperation = 'lighter';
    for (const link of this.#links) this.#stream(pen, link, now, u, still);
    if (this.#string) this.#strung(pen, this.#string, now, u, still);
    if (this.times) { this.#path(pen, this.times, now, u, still); if (this.times.looks) this.#looks(pen, this.times.looks, this.times.on, u, fine); }
    if (this.sides) this.#shore(pen, this.sides, now, u, still);
    pen.fillStyle = this.#tone.look; this.#motes = this.#motes.filter(mote => now < mote.from + mote.ms);
    for (const mote of this.#motes) {
      const t = (now - mote.from) / mote.ms; if (t < 0) continue;
      const e = t < .5 ? 2 * t * t : 1 - (2 - 2 * t) ** 2 / 2, dx = mote.b.x - mote.a.x, dy = mote.b.y - mote.a.y, far = Math.hypot(dx, dy) || 1, bow = Math.sin(Math.PI * e) * mote.bow;
      this.#dot(pen, mote.a.x + dx * e - dy / far * bow, mote.a.y + dy * e + dx / far * bow, mote.size * (1 - .35 * e) * Math.max(1, u), Math.min(1, t * 5) * (1 - t ** 4) * .9, mote.gold ? this.#tone.gold : this.#tone.look);
    }
    this.#warm(pen, now, u, still);
    for (const pair of this.#pairs) {
      const t = still ? 1 : ease((now - pair.since) / 1100), R = (pair.alone ? 30 : 74) * u, turn = (still ? 0 : now / 900) + pair.turn, x = mix(pair.from.x, pair.at.x, t), y = mix(pair.from.y, pair.at.y, t), tone = pair.gold ? this.#tone.accent : this.#tone.look;
      for (let at = 0; at < 44; at += 1) this.#dot(pen, x + Math.cos(turn - at * .045) * R * t, y + Math.sin(turn - at * .045) * R * .8 * t, (pair.alone ? 2.2 : 3.4) * (1 - at / 50) * u, .85 * (1 - at / 44) ** 2, tone);
      this.#glow(pen, { x: x + Math.cos(turn) * R * t, y: y + Math.sin(turn) * R * .8 * t }, (pair.alone ? 14 : 22) * u, .8, tone);
    }
    pen.globalAlpha = 1;
  };
  #warm(pen: CanvasRenderingContext2D, now: number, u: number, still: boolean) {
    const { x, y, r } = this.#star, size = .45 + .55 * r;
    for (const [nth, since] of this.#lights.entries()) {
      const R = (46 + 190 * r) * u * (still ? 1 : ease((now - since) / 900)), turn = (still ? 0 : now / 1900) + nth * 2.3, at = (a: number) => ({ x: x + Math.cos(a) * R, y: y + Math.sin(a) * R * .42 });
      for (let part = 0; part < 34; part += 1) { const dot = at(turn - part * .035); this.#dot(pen, dot.x, dot.y, 2.6 * size * u * (1 - part / 40), .6 * (1 - part / 34) ** 2, this.#tone.gold); }
      this.#glow(pen, at(turn), 18 * size * u, .95, this.#tone.gold);
    }
  }
  /** The time gone by is a path of light, and the star's own light stands where it is told of. */
  #path(pen: CanvasRenderingContext2D, { names, on, looks, nights }: Times, now: number, u: number, still: boolean) {
    const W = this.offsetWidth, to = this.#time(on, names.length), wide = Math.max(400, names.length * 100 + 120) * u, low = looks ? 158 : 114, y = (x: number) => this.offsetHeight - (low + Math.cos((x - W / 2) / wide * Math.PI / 2) * 16) * u;
    this.#year = this.#year && !still && !looks ? this.#year + (to - this.#year) * .06 : to;
    for (let at = 0; at < 260; at += 1) {
      const x = W / 2 - wide + 2 * wide * ((at * .618034 % 1 + (still ? 0 : now / 90_000)) % 1), rim = Math.min(1, (wide - Math.abs(x - W / 2)) / (90 * u)), near = Math.exp(-(((x - this.#year) / (70 * u)) ** 2));
      this.#dot(pen, x, y(x) + Math.sin(at * 7.3 + (still ? 0 : now / 1100)) * 3 * u, (.7 + 1.1 * (at * .53 % 1) ** 2) * u, rim * (.16 + .7 * near), nights?.[Math.round((x - W / 2) / (200 * u) + (names.length - 1) / 2)] ? this.#tone.dream : at % 7 ? this.#tone.look : this.#tone.gold);
    }
    this.#glow(pen, { x: this.#year, y: y(this.#year) }, 26 * u, .9, this.#tone.look);
  }
  /** The looks it had stand on the path, small as they are in the corner; one of them is drawn anew at a time. */
  #looks(pen: CanvasRenderingContext2D, looks: (Look | null)[], on: number, u: number, fine: number) {
    const s = .4 * u * fine, w = Math.round(WIDE / 3 * s), h = Math.round(HIGH / 3 * s); this.#turn += 1;
    for (const [at, look] of looks.entries()) {
      let one = this.#small[at]; if (one?.look !== look || one.pen.canvas.width !== w) { const own = document.createElement('canvas').getContext('2d')!; own.canvas.width = w; own.canvas.height = h; own.setTransform(s, 0, 0, s, w / 2, h / 2); this.#small[at] = one = { pen: own, look, draw: starBody(own, () => ({ from: look, to: look, at: 1 })) }; one.draw(at * 5 + 2, 0, 0, 0, 1, 0, [...MOODS.calm], 0); }
      if (!motionReduced() && this.#turn % (looks.length * 2) === at * 2) one.draw(this.#clock * .8 + at * 5 + 2, 0, 0, 0, 1, 0, [...MOODS.calm], 0);
      const near = Math.max(0, 1 - Math.abs(on - at)), size = mix(.8, 1.2, near) / fine, x = this.#time(at, looks.length); pen.globalAlpha = mix(.55, 1, near); pen.drawImage(one.pen.canvas, x - w * size / 2, this.offsetHeight - 168 * u - h * size / 2, w * size, h * size);
    }
  }
  /** Under what each likes the light gathers. */
  #shore(pen: CanvasRenderingContext2D, sides: { count: number; x: number }[], now: number, u: number, still: boolean) {
    const W = this.offsetWidth, y = this.offsetHeight - 108 * u;
    for (let at = 0; at < 240; at += 1) {
      const f = (at * .618034 + (still ? 0 : now / 90_000)) % 1, x = W / 2 + (f - .5) * 1660 * u, near = Math.min(2, Math.max(...sides.map(side => side.count * Math.exp(-(((x - side.x) / (130 * u)) ** 2)))));
      this.#dot(pen, x, y + Math.sin(at * 5.1 + (still ? 0 : now / 1700)) * (4 + 5 * near) * u, (.9 + .8 * near * (at * .37 % 1)) * u, Math.sin(Math.PI * f) * (.16 + .32 * near), at % 7 ? this.#tone.look : this.#tone.gold);
    }
  }
  #time(at: number, count: number) { return this.offsetWidth / 2 + (at - (count - 1) / 2) * 200 * this.unit; }
  #dot(pen: CanvasRenderingContext2D, x: number, y: number, r: number, light: number, tone: string) { pen.globalAlpha = Math.max(0, light); pen.fillStyle = tone; pen.beginPath(); pen.arc(x, y, Math.max(.2, r), 0, 7); pen.fill(); }
  #glow(pen: CanvasRenderingContext2D, { x, y }: Point, r: number, light: number, tone: string) { const shade = pen.createRadialGradient(x, y, 0, x, y, r); shade.addColorStop(0, tone); shade.addColorStop(1, 'transparent'); pen.globalAlpha = Math.max(0, Math.min(1, light)); pen.fillStyle = shade; pen.fillRect(x - r, y - r, 2 * r, 2 * r); }
  #strung(pen: CanvasRenderingContext2D, { points, from }: { points: Point[]; from: number }, now: number, u: number, still: boolean) {
    const star = this.#star, way = [{ x: star.x - 62 * u, y: star.y - 10 * u }, ...points], done = (still ? 1 : ease((now - from) / 1400)) * points.length;
    pen.save(); pen.globalAlpha = .55; pen.strokeStyle = pen.shadowColor = this.#tone.look; pen.lineWidth = Math.max(1, 1.2 * u); pen.shadowBlur = 9 * u; pen.beginPath(); pen.moveTo(way[0].x, way[0].y);
    for (let at = 1; at <= Math.ceil(done); at += 1) { const k = Math.min(1, done - at + 1), a = way[at - 1], b = way[at]; pen.lineTo(mix(a.x, b.x, k), mix(a.y, b.y, k)); }
    pen.stroke(); pen.restore(); points.forEach((point, at) => { if (at < done - .5) this.#dot(pen, point.x, point.y, 2.6 * u, .95, this.#tone.look); });
  }
  #stream(pen: CanvasRenderingContext2D, { a, b, under, from }: Link, now: number, u: number, still: boolean) {
    const t = still ? 1 : ease((now - from) / 800), c1 = { x: mix(a.x, b.x, .4), y: a.y }, c2 = { x: mix(a.x, b.x, .62), y: b.y };
    for (let at = 0, count = Math.min(300, Math.hypot(b.x - a.x, b.y - a.y) / u * .55); at < count; at += 1) {
      const f = (at * .618 + (still ? 0 : now / 5200)) % 1; if (f > t) continue; const v = 1 - f, along = (key: 'x' | 'y') => v * v * v * a[key] + 3 * v * v * f * c1[key] + 3 * v * f * f * c2[key] + f * f * f * b[key];
      this.#dot(pen, along('x'), along('y') + Math.sin(at * 7.3 + now / 900) * 4 * Math.sin(Math.PI * f), (.5 + (at * .37) % 1) * Math.max(1, u), Math.sin(Math.PI * Math.min(1, f * .92 + .08)) * (.45 + .55 * ((at * .37) % 1)) * .8, at % 7 ? this.#tone.look : this.#tone.gold);
    }
    if (t <= .9) return; const full = (t - .9) * 10, pulse = still ? .8 : .6 + .4 * Math.sin(now / 420);
    if (under) { const shade = pen.createLinearGradient(under.x, 0, under.x + under.w, 0); shade.addColorStop(0, 'transparent'); shade.addColorStop(.12, this.#tone.look); shade.addColorStop(.88, this.#tone.look); shade.addColorStop(1, 'transparent'); pen.globalAlpha = .2 * full * pulse; pen.fillStyle = shade; pen.fillRect(under.x - 4, under.y, under.w + 8, under.h); }
    else this.#glow(pen, b, 52 * u, .7 * full * pulse, this.#tone.look);
  }
  #body(now: number, u: number, still: boolean) {
    const canvas = this.renderRoot.querySelector<HTMLCanvasElement>('.star')!, star = this.#star, float = still ? 0 : Math.sin(now / 1300) * 7 * Math.min(1, star.r * 1.6) * u;
    canvas.style.transform = `translate(${star.x - WIDE * u / 2}px,${star.y - HIGH * u / 2 + float}px) scale(${star.r})`;
    const form = this.#form, own = form ? form.from || form.to : worn(), fine = Math.max(.75, Math.min(2, u * devicePixelRatio)) * (own ? Math.min(1, Math.ceil(this.#to.r * 4) / 4) : 1), dt = Math.min(85, now - this.#drawn);
    if (form && this.#turned) form.at = Math.min(1, (now - this.#turned.since) / this.#turned.ms); this.#held += (Number(this.#holding) - this.#held) * (still ? 1 : .16); this.#dress(form ? form.at < .5 || this.#held > .5 ? form.from : form.to : worn());
    if (dt < 30 || still && this.#drawn && this.#scale === fine) return; this.#drawn = now;
    const pen = canvas.getContext('2d')!; this.#draw ||= starBody(pen, this.#showing);
    if (Math.abs(this.#scale - fine) > .001) { this.#scale = fine; canvas.width = WIDE * fine; canvas.height = HIGH * fine; pen.setTransform(3 * fine, 0, 0, 3 * fine, WIDE * fine / 2, HIGH * fine / 2); }
    this.#shape = this.#shape.map((value, at) => value + (this.#want[at] - value) * (still ? 1 : .07));
    this.#flash *= .94; this.#energy += (this.#busy - this.#energy) * .12; for (const key of ['x', 'y'] as const) this.#lean[key] += (this.#toward[key] - this.#lean[key]) * .1; this.#clock += dt * (this.#busy ? .0022 : .001);
    this.#draw!(this.#clock, this.#energy, still ? 0 : this.#lean.x, still ? 0 : this.#lean.y, own ? Math.min(1, Math.max(0, (.5 - star.r) / .35)) : Number(star.r < .4), 0, this.#shape, this.#flash);
  }
  render() {
    const { seat, keys, times, sides, night } = this, u = this.unit, wide = !['', 'greet', 'look'].includes(night), hold = (on: boolean) => (event: Event) => { if (event instanceof KeyboardEvent && event.key !== ' ' && event.key !== 'Enter') return; this.#holding = on; };
    const placed = ({ box, spot }: Shown) => spot ? `transform:translate(${spot.x - box.x - box.w / 2}px,${spot.y - box.y - box.h / 2}px) scale(${spot.z});` : '';
    const key = (words: unknown, text: string, line: number) => html`<span class="key" data-line=${line} ?data-look=${this.looked === line} role=${keys ? 'button' : nothing} tabindex=${keys ? 0 : nothing} aria-label=${keys ? text : nothing} @pointerenter=${() => this.keys?.look(line)} @pointerleave=${() => this.keys?.leave()} @focus=${() => this.keys?.look(line)} @blur=${() => this.keys?.leave()} @click=${() => this.keys?.press(line)} @keydown=${(event: KeyboardEvent) => { if (this.keys && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); this.keys.press(line); } }}>${words}</span>`;
    return html`<div class="night" data-all=${night || nothing} ?data-way=${this.way} ?data-on=${this.lines.length > 0 || !!this.field} ?data-talk=${!!this.field} ?data-back=${this.back} style="--w:${seat.w}px;--x:${seat.x}px;--y:${seat.y + 200 * u}px"></div>
      ${this.pictures.map((shown, at) => { const { src, box, state, take, held, day } = shown; return html`<img class="pic" draggable="false" ?data-soft=${!['', 'greet', 'game'].includes(night)} ?data-hand=${Boolean(shown.spot)} ?data-held=${held} ?data-day=${Boolean(day)} @pointerenter=${day ? () => { this.tag = shown; } : nothing} @pointerleave=${day ? () => { this.tag = null; } : nothing} data-state=${state} src=${src} alt=${take?.label || ''} role=${take ? 'button' : nothing} tabindex=${take ? 0 : nothing} @pointerdown=${(event: PointerEvent) => { if (take && event.button === 0) { event.preventDefault(); take.run(event); } }} @keydown=${(event: KeyboardEvent) => { if (take && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); take.run(); } }} style="--at:${at};${placed(shown)}left:${box.x}px;top:${box.y}px;width:${box.w}px;height:${box.h}px">`; })}
      ${this.tag?.state === 'on' ? html`<span class="tag" style="left:${this.tag.at(.5, 1).x}px;top:${this.tag.at(.5, 1).y + this.tag.box.h * .1}px">${this.tag.day}</span>` : nothing}
      <canvas class="star" ?data-asleep=${this.asleep} aria-hidden="true"></canvas><canvas class="air" aria-hidden="true"></canvas>${this.touch ? html`<button type="button" class="touch" aria-label=${koEn('전의 모습 보기', 'See how I was')} style="left:${seat.x}px;top:${seat.y}px;width:${420 * seat.r * u}px" @pointerdown=${(event: PointerEvent) => { (event.currentTarget as Element).setPointerCapture(event.pointerId); this.#holding = true; }} @pointerup=${hold(false)} @pointercancel=${hold(false)} @keydown=${hold(true)} @keyup=${hold(false)} @blur=${hold(false)}></button>` : nothing}
      <div class="low" ?data-known=${wide} style="left:${seat.x}px;top:${seat.y + 300 * seat.r * u}px;width:${seat.w}px">
        ${this.mine ? html`<p class="mine">${this.#mine(this.mine)}</p>` : nothing}
        ${keyed(this.lines, this.lines.length ? html`<div class="said" ?data-look=${this.looked >= 0} aria-hidden=${keys ? nothing : 'true'}>${this.lines.map((line, at) => html`<p ?data-maybe=${line.startsWith('?')} ?data-gold=${line.startsWith('*')}>${parts(line.replace(/^[?*]/, '')).map(part => { const words = part.text.split(/( )/).map(word => html`<i>${[...word].map(letter => html`<u>${letter}</u>`)}</i>`); return part.key ? key(words, part.text, at) : words; })}</p>`)}</div>` : nothing)}
        ${this.note ? html`<p class="note" ?data-gold=${this.note.gold}><span role="status">${this.note.text}</span><button type="button" @click=${this.note.run}>${this.note.label}</button></p>` : nothing}
        ${this.answers.length || this.hush ? html`<div class="answers">${this.answers.map(({ label, run, point }) => html`<button type="button" class="answer" @click=${run} @pointerenter=${() => point?.(true)} @pointerleave=${() => point?.(false)}>${label}</button>`)}</div>` : nothing}
        ${this.hush ? html`<button type="button" class="hush" ?data-plain=${this.hush.plain} ?data-lively=${this.hush.lively} @click=${this.hush.run}>${this.hush.label}</button>` : nothing}
        ${this.field ? html`<textarea class="tell" rows="1" maxlength="2000" autocomplete="off" spellcheck="false" aria-label=${koEn('레미에게 말하기', 'Talk to Remi')} placeholder=${koEn('레미에게 말하기', 'Talk to Remi')} @keydown=${this.#typed}></textarea>` : nothing}${this.foot ? html`<div class="foot">${this.foot}</div>` : nothing}
      </div>
      ${times ? html`<nav>${times.names.map((name, at) => html`<button type="button" class="time" ?data-night=${times.nights?.[at]} aria-pressed=${at === times.on} style="left:${this.#time(at, times.names.length)}px" @click=${() => times.go(at)}>${name}</button>`)}</nav>` : nothing}${sides ? sides.map(({ name, x }) => html`<span class="side" style="left:${x}px">${name}</span>`) : nothing}<span class="heard" role="status">${this.lines.map(line => plain(line.replace(/^[?*]/, ''))).join(' ')}</span>`;
  }
  #mine({ text, hold, lit }: Mine) { const at = hold ? text.indexOf(hold) : -1; return at < 0 ? text : html`${text.slice(0, at)}<mark ?data-lit=${lit}>${hold}</mark>${text.slice(at + hold!.length)}`; }
  // (Letters of a word that is still being put together are not sent, and no key of the app's own hears them.)
  #typed = (event: KeyboardEvent) => {
    if (event.isComposing || event.keyCode === 229) return event.stopPropagation(); if (event.key !== 'Escape') event.stopPropagation(); if (event.key !== 'Enter' || event.shiftKey) return;
    event.preventDefault(); const line = event.currentTarget as HTMLTextAreaElement, text = line.value.trim(); if (text) { this.field?.(text); line.value = ''; }
  };
  static styles = [base, css`
    :host { container-type: size; position: fixed; inset: 0; z-index: var(--layer-star-voice); isolation: isolate; overflow: hidden; pointer-events: none; color: var(--star-ink); font-size: var(--font-size-15); outline: 0; }
    canvas { position: absolute; left: 0; top: 0; }
    .air { width: 100%; height: 100%; z-index: var(--layer-star-light); }
    .star { width: calc(min(100cqw / 1920, 100cqh / 1080) * 1080); height: calc(min(100cqw / 1920, 100cqh / 1080) * 660); mix-blend-mode: screen; will-change: transform; transition: opacity .8s, filter .8s; }
    .star[data-asleep] { opacity: .45; filter: saturate(.25); }
    .night { position: absolute; inset: 0; opacity: 0; transition: opacity .7s; background: radial-gradient(min(38cqw, 62cqh) min(34cqw, 54cqh) at var(--x) var(--y), var(--star-hush), transparent); }
    .night[data-on] { opacity: 1; }
    .night[data-all] { opacity: 1; background: radial-gradient(52% 64% at 58% 40%, var(--star-dusk), transparent 74%), var(--star-ground); }
    .night[data-all=known] { pointer-events: auto; background: radial-gradient(46% 60% at 50% 44%, var(--star-dusk), transparent 76%), var(--star-ground); }
    .night[data-all=taste] { pointer-events: auto; background: radial-gradient(48% 62% at 73% 36%, var(--star-dusk), transparent 76%), var(--star-ground); }
    .night[data-all=game] { pointer-events: auto; background: radial-gradient(48% 60% at 50% 30%, var(--star-dusk), transparent 76%), var(--star-ground); }
    .night[data-all=game][data-way] { background: radial-gradient(48% 60% at 50% 30%, var(--star-rose), transparent 76%), var(--star-ground); }
    .night[data-talk] { background: radial-gradient(calc(var(--w) * .98) 56cqh at var(--x) 43cqh, var(--star-far) 58%, transparent); }
    .night[data-back] { background: var(--star-far); }
    .night[data-all=days] { pointer-events: auto; background: radial-gradient(48% 62% at 50% 34%, var(--star-dusk), transparent 76%), var(--star-ground); }
    .night[data-all=dream] { pointer-events: auto; background: radial-gradient(50% 62% at 50% 46%, var(--star-dream-night), transparent 76%), var(--star-ground); }
    .night[data-all=look] { pointer-events: auto; background: radial-gradient(48% 62% at 50% 34%, var(--star-dusk), transparent 76%), var(--star-ground); }
    .touch { position: absolute; z-index: var(--layer-star-front); translate: -50% -50%; aspect-ratio: 1; border-radius: 50%; touch-action: none; }
    .pic { position: absolute; border-radius: var(--radius-18); object-fit: cover; box-shadow: var(--star-lift); opacity: 0; scale: .94; filter: blur(14px) brightness(1.5); transition: opacity .9s, filter .8s, scale .9s var(--ease-motion); }
    .pic[data-state=on] { opacity: 1; scale: 1; filter: none; }
    .pic[data-state=dim] { opacity: .38; scale: .97; filter: none; }
    .pic[data-state=away] { opacity: 0; scale: .9; filter: blur(10px); transition-duration: .35s; }
    .pic[data-soft] { --star-edge: 25%; box-shadow: none; mask-image: radial-gradient(closest-side, var(--color-ink) var(--star-edge), transparent calc(var(--star-edge) + 75%)); transition: opacity .7s, filter .7s, scale .9s var(--ease-motion), --star-edge .7s; }
    .pic[data-state=far] { opacity: .42; scale: .9; filter: saturate(.7); }
    .pic[data-state=near] { --star-edge: 145%; opacity: 1; scale: 1.06; filter: none; }
    .pic[data-state=off] { opacity: .05; scale: .86; filter: blur(3px); }
    .pic[data-day] { pointer-events: auto; border-radius: var(--radius-8); box-shadow: var(--shadow-star-frame); }
    .pic[data-day][data-state=on]:hover { scale: 1.16; z-index: var(--layer-star-back); }
    .tag { position: absolute; z-index: var(--layer-star-front); translate: -50% 0; white-space: nowrap; color: var(--star-soft); font-size: var(--font-size-star-foot); animation: star-answer .25s both; }
    .pic[role] { pointer-events: auto; cursor: pointer; outline-offset: 4px; }
    .pic[data-hand] { cursor: grab; touch-action: none; z-index: var(--layer-star-back); animation: star-drift 9s calc(var(--at) * -1.7s) ease-in-out infinite alternate; transition: opacity .6s, filter .6s, scale .6s var(--ease-motion), --star-edge .6s, transform .9s var(--ease-motion); }
    .pic[data-hand][data-state=far] { --star-edge: 30%; opacity: .62; scale: 1; }
    .pic[data-hand][data-state=on] { --star-edge: 55%; opacity: .92; }
    .pic[data-hand][data-state=near] { scale: 1; }
    .pic[data-hand][data-state=off] { opacity: .2; scale: 1; filter: saturate(.3); }
    .pic[data-hand]:is([data-state=far], [data-state=on]):hover { --star-edge: 75%; opacity: 1; filter: none; }
    .pic[data-held] { cursor: grabbing; z-index: var(--layer-star-held); animation: none; transition-duration: .5s, .5s, .5s, .5s, .09s; }
    .side { position: absolute; bottom: calc(min(100cqw / 1920, 100cqh / 1080) * 50); translate: -50% 0; font-size: var(--font-size-star-answer); font-weight: var(--weight-medium); color: var(--star-ink); animation: star-answer .9s both; }
    @keyframes star-drift { from { translate: -5px -6px; } to { translate: 5px 6px; } }
    .low { position: absolute; z-index: var(--layer-star-front); translate: -50% 0; display: flex; flex-direction: column; align-items: center; text-align: center; }
    .said { font-size: var(--font-size-star-voice); font-weight: var(--weight-medium); letter-spacing: -.015em; line-height: 1.6; text-wrap: balance; }
    p { margin: 0; }
    p + p { margin-top: 10px; }
    i { display: inline-block; font-style: normal; white-space: pre; }
    u { display: inline-block; white-space: pre; text-decoration: none; opacity: 0; color: var(--star-look); text-shadow: 0 0 22px var(--star-look); transition: opacity .34s, color 1.3s, text-shadow 1.3s; }
    u.in { opacity: 1; color: var(--star-ink); text-shadow: 0 0 0 transparent; }
    .key u.in { color: var(--star-lit); text-shadow: 0 0 20px var(--star-look); }
    [data-known] .said { font-size: var(--font-size-star-known); line-height: 1.55; }
    [data-known] p + p { margin-top: .5em; }
    .key[role] { pointer-events: auto; cursor: pointer; border-radius: var(--radius-8); }
    .key[role] u { transition: opacity .34s, color .35s, text-shadow .35s; }
    [data-gold] .key u.in { color: var(--star-kept); text-shadow: 0 0 20px var(--star-kept); }
    [data-look] [data-gold] .key[data-look] u.in { color: var(--star-kept); }
    [data-maybe] u.in { color: var(--star-soft); } [data-maybe] .key u.in { color: color-mix(in srgb, var(--star-look) 80%, var(--star-soft)); }
    [data-look] u.in, [data-look] .key u.in { color: var(--star-off); text-shadow: none; }
    [data-look] .key[data-look] u.in { color: var(--star-lit); text-shadow: 0 0 26px var(--star-look); }
    button { border: 0; background: none; color: inherit; font: inherit; cursor: pointer; pointer-events: auto; border-radius: var(--radius-pill); }
    .answers { margin-top: 26px; display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; animation: star-answer .45s both; }
    .answer { min-height: 2.85em; padding: .55em 1.4em; line-height: 1.5; background: var(--star-answer); font-size: var(--font-size-star-answer); font-weight: var(--weight-medium); transition: background var(--duration-fast), color var(--duration-fast); }
    .answer:hover { background: var(--star-lit); color: var(--star-ground); }
    .mine { margin-bottom: 22px; color: var(--star-soft); font-size: var(--font-size-star-answer); font-weight: var(--weight-medium); line-height: 1.55; text-wrap: balance; word-break: keep-all; overflow-wrap: anywhere; animation: star-answer .4s both; }
    mark { background: none; color: inherit; transition: color .5s, text-shadow .5s; } mark[data-lit] { color: var(--star-kept); text-shadow: 0 0 18px var(--star-kept); }
    .note { margin-top: 24px; display: flex; align-items: center; gap: 10px; color: var(--star-soft); font-size: var(--font-size-star-answer); font-weight: var(--weight-medium); animation: star-answer .6s both; }
    .note[data-gold] { color: var(--star-kept); } .note[data-gold]::before { content: ''; flex: none; width: 7px; height: 7px; border-radius: 50%; background: var(--star-kept); box-shadow: var(--shadow-star-kept); }
    .note button, .foot button { padding: 6px 12px; color: var(--star-soft); transition: background var(--duration-fast), color var(--duration-fast); } .note button { flex: none; } :is(.note, .foot) button:hover { background: var(--star-answer); color: var(--star-ink); }
    .tell { width: 100%; max-height: 7.5em; margin-top: 34px; padding: 6px 0; resize: none; border: 0; background: none; color: inherit; font: inherit; font-size: var(--font-size-star-voice); font-weight: var(--weight-medium); line-height: 1.5; text-align: center; word-break: keep-all; field-sizing: content; scrollbar-width: none; caret-color: var(--star-look); pointer-events: auto; animation: star-answer .5s both; }
    .tell:focus-visible { outline: 0; } /* Nothing stands round it: its caret has the light of the star. */
    .tell::placeholder { color: var(--star-off); }
    .foot { margin-top: 22px; display: flex; flex-wrap: wrap; justify-content: center; align-items: center; gap: 2px 4px; color: var(--star-off); font-size: var(--font-size-star-foot); animation: star-answer .5s .3s both; }
    .foot > * { flex: none; } .foot hr { flex: none; width: 100%; height: 0; margin: 0; border: 0; }
    .foot button[aria-pressed=true] { color: var(--star-lit); } .foot button[aria-pressed=false] { color: var(--star-off); text-decoration: line-through; }
    .hush { margin-top: 14px; padding: 7px 15px; display: flex; align-items: center; gap: 9px; color: var(--star-soft); font-size: var(--font-size-star-answer); animation: star-answer .45s .1s both; transition: background var(--duration-fast), color var(--duration-fast); }
    .hush:hover { color: var(--star-ink); background: var(--star-answer); }
    .hush::before { content: ''; width: 14px; height: 14px; background: radial-gradient(circle at 82% 26%, transparent 7px, currentColor 7.5px); border-radius: 50%; rotate: -10deg; }
    .hush[data-plain]::before { display: none; }
    .hush[data-lively]::before { width: 9px; height: 9px; background: var(--star-look); }
    .time { position: absolute; bottom: calc(min(100cqw / 1920, 100cqh / 1080) * 44); translate: -50% 0; min-height: 2.5em; padding: 0 1.1em; font-size: var(--font-size-star-answer); font-weight: var(--weight-medium); color: var(--star-off); transition: color .4s; }
    .time[data-night] { color: var(--star-dream-off); }
    .time:hover, .time[aria-pressed=true] { color: var(--star-ink); } .time[data-night]:is(:hover, [aria-pressed=true]) { color: var(--star-dream); }
    .heard { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
    @keyframes star-answer { from { opacity: 0; } }
    @container (max-height: 900px) { .mine { margin-bottom: 10px; } .tell { margin-top: 14px; } .foot { margin-top: 8px; } .note, .answers { margin-top: 14px; } }
    @container style(--motion: reduced) { .night, .pic, .pic[data-soft], .pic[data-hand], u, .key[role] u, .star, mark { transition: none; } .answers, .hush, .mine, .note, .tell, .foot, .side, .pic[data-hand] { animation: none; } }
  `];
}
customElements.define('awiw-star-voice', StarVoice);

/** Over at once when it is interrupted. */
export function wait(ms: number, signal: AbortSignal) { return new Promise<void>(done => { if (signal.aborted) return done(); const timer = setTimeout(done, ms); signal.addEventListener('abort', () => { clearTimeout(timer); done(); }, { once: true }); }); }
/** Where a phrase stands in a field: the same words are laid out once more beside it, unseen. */
export function phraseBox(field: Field, phrase: string): DOMRect | undefined {
  const at = field.value.indexOf(phrase); if (!phrase || at < 0) return;
  const twin = document.createElement('div'), own = getComputedStyle(field), box = field.getBoundingClientRect(), z = box.width / field.offsetWidth || 1;
  for (const name of ['font', 'letterSpacing', 'wordSpacing', 'lineHeight', 'padding', 'border', 'boxSizing', 'textIndent', 'textTransform', 'wordBreak', 'overflowWrap', 'textAlign', 'tabSize'] as const) twin.style[name] = own[name];
  Object.assign(twin.style, { position: 'absolute', left: '0', top: '0', width: field.clientWidth + 'px', whiteSpace: field instanceof HTMLInputElement ? 'pre' : 'pre-wrap', visibility: 'hidden', pointerEvents: 'none' });
  twin.textContent = field.value; field.after(twin); const range = document.createRange(); range.setStart(twin.firstChild!, at); range.setEnd(twin.firstChild!, at + phrase.length);
  const row = range.getClientRects()[0], from = twin.getBoundingClientRect(); twin.remove(); if (!row) return;
  const found = new DOMRect(box.x + row.x - from.x - field.scrollLeft * z, box.y + row.y - from.y - field.scrollTop * z, row.width, row.height);
  return found.bottom > box.top && found.top < box.bottom ? found : undefined;
}
