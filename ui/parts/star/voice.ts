// The star, speaking first. It comes out of its corner, its light settles into the letters of what it says, dust runs from the end of
// a line to the thing it means, and what can be answered stands under the words. What is said and when is friend.ts.
import { css, html, LitElement, nothing } from 'lit';
import { keyed } from 'lit/directives/keyed.js';
import { nebula } from '../../../shared/star-nebula.js';
import { base, motionReduced } from '../base.ts';

type Point = { x: number; y: number };
export type Box = Point & { w: number; h: number };
export type Taken = { from: DOMRect; shape: number[]; back: () => void };
export type Answer = { label: string; run: () => void; lively?: boolean };
/** A picture it brings: `at` a place in it. */
export type Shown = { src: string; box: Box; state: '' | 'on' | 'dim' | 'away'; at: (x: number, y: number) => Point };
/** Where the star stands, how large, and how wide it speaks. */
export type Seat = Point & { r: number; w: number };
type Mote = { a: Point; b: Point; bow: number; from: number; ms: number; gold: boolean; size: number };
type Link = { a: Point; b: Point; under?: Box; from: number };
type Pair = { at: Point; from: Point; gold: boolean; turn: number; alone: boolean; since: number };
const WIDE = 1080, HIGH = 660, LETTER = 46, STOP = 190, BREATH = 620;
const MOODS = { calm: [0, 0, 0, 0, 0, 0, 0], seeking: [.8, .35, 0, 0, .3, 0, .35], looking: [.9, 0, 0, .4, 0, 0, 0], sure: [.2, 0, .3, 0, .4, .8, .3], warm: [.1, 0, 0, 0, .5, 0, .75], glad: [0, 0, 0, 0, .9, 0, .9], still: [0, 0, 0, .7, 0, 0, .3] };
const mix = (a: number, b: number, t: number) => a + (b - a) * t, ease = (t: number) => 1 - (1 - Math.min(1, Math.max(0, t))) ** 3, scatter = (n: number) => (Math.random() - .5) * n;

/** The parts of a line; the one in [ ] is what it is about. */
const parts = (line: string) => line.split(/(\[[^\]]+\])/).filter(Boolean).map(part => part.startsWith('[') ? { text: part.slice(1, -1), key: true } : { text: part, key: false });
const plain = (line: string) => line.replace(/[[\]]/g, '');

export class StarVoice extends LitElement {
  static properties = { lines: { state: true }, answers: { state: true }, hush: { state: true }, pictures: { state: true }, seat: { state: true }, night: { state: true } };
  declare lines: string[]; declare answers: Answer[]; declare hush: Answer | null; declare pictures: Shown[]; declare seat: Seat;
  /** The greeting has the whole screen to itself. */
  declare night: boolean;
  taken!: Taken;
  #star = { x: 0, y: 0, r: .1 }; #home = { x: 0, y: 0, r: .1 }; #to = { x: 0, y: 0, r: .1 }; #speed = 420; #leaving?: () => void;
  #want = MOODS.calm; #shape = [...MOODS.calm]; #flash = 0; #busy = 0; #energy = 0; #clock = .8; #lean: Point = { x: 0, y: 0 }; #toward: Point = { x: 0, y: 0 };
  #frame = 0; #last = 0; #drawn = 0; #scale = 0; #draw?: ReturnType<typeof nebula>; #motes: Mote[] = []; #links: Link[] = []; #pairs: Pair[] = []; #life = new AbortController();
  #tone = { look: '', gold: '', accent: '' };
  constructor() { super(); this.lines = []; this.answers = []; this.hush = null; this.pictures = []; this.night = false; this.seat = { x: 0, y: 0, r: .5, w: 440 }; }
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
    this.#tone = { look: tone('--star-look'), gold: tone('--star-gold'), accent: tone('--color-accent') };
    this.#home = { x: x + w / 2, y: y + h / 2, r: w / (WIDE * this.unit) }; this.#star = { ...this.#home }; this.#to = { ...this.#home };
  }
  // --- what it does -----------------------------------------------------------
  mood(mood: keyof typeof MOODS) { this.#want = MOODS[mood]; }
  go({ x, y, r }: { x: number; y: number; r: number }, ms = 420) { this.#to = { x, y, r }; this.#speed = ms; if (motionReduced()) this.#star = { x, y, r }; }
  sit(seat: Seat, ms = 520) { this.seat = seat; this.go(seat, ms); }
  get #letters() { return [...this.renderRoot.querySelectorAll<HTMLElement>('.said u')]; }
  /** Its light settles into one letter after another. False when it was interrupted. */
  async say(lines: string[], signal: AbortSignal, meant?: () => void) {
    this.quietly(); this.lines = lines; await this.updateComplete; const letters = this.#letters; this.#flash = .7;
    if (motionReduced()) { for (const letter of letters) letter.classList.add('in'); meant?.(); return !signal.aborted; }
    const last = letters.filter(letter => letter.closest('.key')).at(-1); let line = letters[0]?.closest('p');
    for (const letter of letters) {
      const now = letter.closest('p'); if (now !== line) { line = now; this.#busy = 0; await wait(BREATH, signal); }
      if (signal.aborted) return false;
      this.#busy = .7; const box = this.onLayer(letter.getBoundingClientRect());
      this.spark(this.#star, { x: box.x + box.w / 2, y: box.y + box.h / 2, w: box.w, h: box.h * .5 }, 3, 460); setTimeout(() => letter.classList.add('in'), 400);
      if (letter === last) setTimeout(() => { if (!signal.aborted && this.lines === lines) meant?.(); }, 460);
      await wait(/[.,?!…]/.test(letter.textContent!) ? STOP : LETTER, signal);
    }
    this.#busy = 0; await wait(420, signal); return !signal.aborted;
  }
  /** What was said goes back into the star. */
  quietly() {
    this.answers = []; this.hush = null; this.#links = []; this.#busy = 0; if (!this.lines.length) return;
    if (!motionReduced()) for (const letter of this.#letters) if (letter.classList.contains('in')) { const { x, y, h } = this.onLayer(letter.getBoundingClientRect()); this.spark({ x, y: y + h / 2 }, { ...this.#star, w: 60, h: 40 }, 2, 520); }
    this.lines = [];
  }
  spark(a: Point, b: Point & Partial<Box>, count: number, ms: number) {
    if (motionReduced()) return; const now = performance.now();
    for (let at = 0; at < count; at += 1) this.#motes.push({ a: { x: a.x + scatter(40), y: a.y + scatter(26) }, b: { x: b.x + scatter(b.w || 8), y: b.y + scatter(b.h || 8) }, bow: scatter(130), from: now + at * 18, ms: ms * (.8 + Math.random() * .4), gold: Math.random() < .2, size: .8 + Math.random() * 1.5 });
  }
  /** Dust from the end of the line with the key in it (so that it crosses no word) to the place that is meant. */
  link(b: Point, under?: Box) {
    const letters = this.#letters, key = letters.filter(letter => letter.closest('.key')).at(-1) || letters.at(-1); if (!key) return;
    const own = this.onLayer(key.getBoundingClientRect()), row = letters.map(letter => this.onLayer(letter.getBoundingClientRect())).filter(box => Math.abs(box.y - own.y) < own.h / 2), left = Math.min(...row.map(box => box.x)), right = Math.max(...row.map(box => box.x + box.w));
    this.#links.push({ a: { x: b.x < left ? left - 12 : right + 12, y: own.y + own.h / 2 }, b, under, from: performance.now() });
  }
  async bring(src: string, box: Box, signal: AbortSignal) {
    const image = new Image(); image.src = src; try { await image.decode(); } catch { return; } if (signal.aborted) return;
    const ratio = image.naturalWidth / image.naturalHeight, w = Math.min(box.w, box.h * ratio), h = w / ratio, own = { x: box.x + (box.w - w) / 2, y: box.y + (box.h - h) / 2, w, h };
    const shown: Shown = { src, box: own, state: '', at: (x, y) => ({ x: own.x + own.w * x, y: own.y + own.h * y }) };
    this.pictures = [...this.pictures, shown]; await this.updateComplete; this.spark(this.#star, { ...shown.at(.5, .5), w: w * .9, h: h * .9 }, 90, 900);
    requestAnimationFrame(() => { if (shown.state === '') this.turn(shown, 'on'); }); return shown;
  }
  turn(shown: Shown, state: Shown['state']) { shown.state = state; this.requestUpdate(); }
  /** Two lights go round what both liked, or each round its own. */
  agree(at: Point[]) { const now = performance.now(), together = at.length === 1; this.#pairs = [0, 1].map(who => ({ at: at[who] || at[0], from: who ? { x: this.seat.x, y: this.offsetHeight } : { ...this.#star }, gold: who === 1, turn: together ? who * Math.PI : 0, alone: !together, since: now })); }
  reply(answers: Answer[], hush: Answer | null) { this.answers = answers; this.hush = hush; }
  /** Back to its corner. `fast`: the person went on with something. */
  leave(fast = false) {
    this.quietly(); this.night = false; this.pictures.forEach(shown => { shown.state = 'away'; }); this.#pairs = []; this.mood('calm'); this.requestUpdate();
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
    pen.fillStyle = this.#tone.look; this.#motes = this.#motes.filter(mote => now < mote.from + mote.ms);
    for (const mote of this.#motes) {
      const t = (now - mote.from) / mote.ms; if (t < 0) continue;
      const e = t < .5 ? 2 * t * t : 1 - (2 - 2 * t) ** 2 / 2, dx = mote.b.x - mote.a.x, dy = mote.b.y - mote.a.y, far = Math.hypot(dx, dy) || 1, bow = Math.sin(Math.PI * e) * mote.bow;
      this.#dot(pen, mote.a.x + dx * e - dy / far * bow, mote.a.y + dy * e + dx / far * bow, mote.size * (1 - .35 * e) * Math.max(1, u), Math.min(1, t * 5) * (1 - t ** 4) * .9, mote.gold ? this.#tone.gold : this.#tone.look);
    }
    for (const pair of this.#pairs) {
      const t = still ? 1 : ease((now - pair.since) / 1100), R = (pair.alone ? 30 : 74) * u, turn = (still ? 0 : now / 900) + pair.turn, x = mix(pair.from.x, pair.at.x, t), y = mix(pair.from.y, pair.at.y, t), tone = pair.gold ? this.#tone.accent : this.#tone.look;
      for (let at = 0; at < 44; at += 1) this.#dot(pen, x + Math.cos(turn - at * .045) * R * t, y + Math.sin(turn - at * .045) * R * .8 * t, (pair.alone ? 2.2 : 3.4) * (1 - at / 50) * u, .85 * (1 - at / 44) ** 2, tone);
      this.#glow(pen, { x: x + Math.cos(turn) * R * t, y: y + Math.sin(turn) * R * .8 * t }, (pair.alone ? 14 : 22) * u, .8, tone);
    }
    pen.globalAlpha = 1;
  };
  #dot(pen: CanvasRenderingContext2D, x: number, y: number, r: number, light: number, tone: string) { pen.globalAlpha = Math.max(0, light); pen.fillStyle = tone; pen.beginPath(); pen.arc(x, y, Math.max(.2, r), 0, 7); pen.fill(); }
  #glow(pen: CanvasRenderingContext2D, { x, y }: Point, r: number, light: number, tone: string) { const shade = pen.createRadialGradient(x, y, 0, x, y, r); shade.addColorStop(0, tone); shade.addColorStop(1, 'transparent'); pen.globalAlpha = Math.max(0, Math.min(1, light)); pen.fillStyle = shade; pen.fillRect(x - r, y - r, 2 * r, 2 * r); }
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
    const fine = Math.max(.75, Math.min(2, u * devicePixelRatio)), dt = Math.min(85, now - this.#drawn); if (dt < 30 || still && this.#drawn && this.#scale === fine) return; this.#drawn = now;
    const pen = canvas.getContext('2d')!; this.#draw ||= nebula(pen);
    if (this.#scale !== fine) { this.#scale = fine; canvas.width = WIDE * fine; canvas.height = HIGH * fine; pen.setTransform(3 * fine, 0, 0, 3 * fine, WIDE * fine / 2, HIGH * fine / 2); }
    this.#shape = this.#shape.map((value, at) => value + (Math.max(-1, Math.min(1, this.taken.shape[at] * .5 + this.#want[at])) - value) * (still ? 1 : .07));
    this.#flash *= .94; this.#energy += (this.#busy - this.#energy) * .12; for (const key of ['x', 'y'] as const) this.#lean[key] += (this.#toward[key] - this.#lean[key]) * .1; this.#clock += dt * (this.#busy ? .0022 : .001);
    this.#draw!(this.#clock, this.#energy, still ? 0 : this.#lean.x, still ? 0 : this.#lean.y, star.r < .4, 0, this.#shape, this.#flash);
  }
  render() {
    const { seat } = this, u = this.unit;
    return html`<div class="night" ?data-all=${this.night} ?data-on=${this.lines.length > 0} style="--x:${seat.x}px;--y:${seat.y + 200 * u}px"></div>
      ${this.pictures.map(({ src, box, state }) => html`<img class="pic" data-state=${state} src=${src} alt="" style="left:${box.x}px;top:${box.y}px;width:${box.w}px;height:${box.h}px">`)}
      <canvas class="star" aria-hidden="true"></canvas><canvas class="air" aria-hidden="true"></canvas>
      <div class="low" style="left:${seat.x}px;top:${seat.y + 300 * seat.r * u}px;width:${seat.w}px">
        ${keyed(this.lines, this.lines.length ? html`<div class="said" aria-hidden="true">${this.lines.map(line => html`<p>${parts(line).map(part => { const words = part.text.split(/( )/).map(word => html`<i>${[...word].map(letter => html`<u>${letter}</u>`)}</i>`); return part.key ? html`<span class="key">${words}</span>` : words; })}</p>`)}</div>` : nothing)}
        ${this.answers.length || this.hush ? html`<div class="answers">${this.answers.map(({ label, run }) => html`<button type="button" class="answer" @click=${run}>${label}</button>`)}</div>` : nothing}
        ${this.hush ? html`<button type="button" class="hush" ?data-lively=${this.hush.lively} @click=${this.hush.run}>${this.hush.label}</button>` : nothing}
      </div><span class="heard" role="status">${this.lines.map(plain).join(' ')}</span>`;
  }
  static styles = [base, css`
    :host { container-type: size; position: fixed; inset: 0; z-index: var(--layer-star-voice); isolation: isolate; overflow: hidden; pointer-events: none; color: var(--star-ink); font-size: var(--font-size-15); }
    canvas { position: absolute; left: 0; top: 0; }
    .air { width: 100%; height: 100%; }
    .star { width: calc(min(100cqw / 1920, 100cqh / 1080) * 1080); height: calc(min(100cqw / 1920, 100cqh / 1080) * 660); mix-blend-mode: screen; will-change: transform; }
    .night { position: absolute; inset: 0; opacity: 0; transition: opacity .7s; background: radial-gradient(min(38cqw, 62cqh) min(34cqw, 54cqh) at var(--x) var(--y), var(--star-hush), transparent); }
    .night[data-on] { opacity: 1; }
    .night[data-all] { opacity: 1; background: radial-gradient(52% 64% at 58% 40%, var(--star-dusk), transparent 74%), var(--star-ground); }
    .pic { position: absolute; border-radius: var(--radius-18); object-fit: cover; box-shadow: var(--star-lift); opacity: 0; scale: .94; filter: blur(14px) brightness(1.5); transition: opacity .9s, filter .8s, scale .9s var(--ease-motion); }
    .pic[data-state=on] { opacity: 1; scale: 1; filter: none; }
    .pic[data-state=dim] { opacity: .38; scale: .97; filter: none; }
    .pic[data-state=away] { opacity: 0; scale: .9; filter: blur(10px); transition-duration: .35s; }
    .low { position: absolute; translate: -50% 0; display: flex; flex-direction: column; align-items: center; text-align: center; }
    .said { font-size: var(--font-size-star-voice); font-weight: var(--weight-semibold); letter-spacing: -.015em; line-height: 1.6; text-wrap: balance; }
    p { margin: 0; }
    p + p { margin-top: 10px; }
    i { display: inline-block; font-style: normal; white-space: pre; }
    u { display: inline-block; white-space: pre; text-decoration: none; opacity: 0; color: var(--star-look); text-shadow: 0 0 22px var(--star-look); transition: opacity .34s, color 1.3s, text-shadow 1.3s; }
    u.in { opacity: 1; color: var(--star-ink); text-shadow: 0 0 0 transparent; }
    .key u.in { color: var(--star-lit); text-shadow: 0 0 20px var(--star-look); }
    button { border: 0; background: none; color: inherit; font: inherit; cursor: pointer; pointer-events: auto; border-radius: var(--radius-pill); }
    .answers { margin-top: 26px; display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; animation: star-answer .45s both; }
    .answer { min-height: 46px; padding: 0 22px; background: var(--star-answer); font-size: var(--font-size-16); font-weight: var(--weight-semibold); transition: background var(--duration-fast), color var(--duration-fast); }
    .answer:hover { background: var(--star-lit); color: var(--star-ground); }
    .hush { margin-top: 14px; padding: 7px 15px; display: flex; align-items: center; gap: 9px; color: var(--star-soft); animation: star-answer .45s .1s both; transition: background var(--duration-fast), color var(--duration-fast); }
    .hush:hover { color: var(--star-ink); background: var(--star-answer); }
    .hush::before { content: ''; width: 14px; height: 14px; background: radial-gradient(circle at 82% 26%, transparent 7px, currentColor 7.5px); border-radius: 50%; rotate: -10deg; }
    .hush[data-lively]::before { width: 9px; height: 9px; background: var(--star-look); }
    .heard { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
    @keyframes star-answer { from { opacity: 0; } }
    @container style(--motion: reduced) { .night, .pic, u { transition: none; } .answers, .hush { animation: none; } }
  `];
}
customElements.define('awiw-star-voice', StarVoice);

/** Over at once when it is interrupted. */
export function wait(ms: number, signal: AbortSignal) { return new Promise<void>(done => { if (signal.aborted) return done(); const timer = setTimeout(done, ms); signal.addEventListener('abort', () => { clearTimeout(timer); done(); }, { once: true }); }); }
/** Where a phrase stands in a field: the same words are laid out once more beside it, unseen. */
export function phraseBox(field: HTMLTextAreaElement, phrase: string): DOMRect | undefined {
  const at = field.value.indexOf(phrase); if (!phrase || at < 0) return;
  const twin = document.createElement('div'), own = getComputedStyle(field), box = field.getBoundingClientRect(), z = box.width / field.offsetWidth || 1;
  for (const name of ['font', 'letterSpacing', 'wordSpacing', 'lineHeight', 'padding', 'border', 'boxSizing', 'textIndent', 'textTransform', 'wordBreak', 'overflowWrap', 'textAlign', 'tabSize'] as const) twin.style[name] = own[name];
  Object.assign(twin.style, { position: 'absolute', left: '0', top: '0', width: field.clientWidth + 'px', whiteSpace: 'pre-wrap', visibility: 'hidden', pointerEvents: 'none' });
  twin.textContent = field.value; field.after(twin); const range = document.createRange(); range.setStart(twin.firstChild!, at); range.setEnd(twin.firstChild!, at + phrase.length);
  const row = range.getClientRects()[0], from = twin.getBoundingClientRect(); twin.remove(); if (!row) return;
  const found = new DOMRect(box.x + row.x - from.x, box.y + row.y - from.y - field.scrollTop * z, row.width, row.height);
  return found.bottom > box.top && found.top < box.bottom ? found : undefined;
}
