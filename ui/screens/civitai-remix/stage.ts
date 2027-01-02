import { motionReduced } from '../../parts/base.ts';
import { asFinished, isRunning, keptPicture, largeOf, smallOf, type Material, type PastRemix, type RemixJob, type RemixKind } from '../../data/remix.ts';
import { LENS, LightTable, type Essence, type Plate, type Texture } from './light-table.ts';
import { PastRing } from './past.ts';

/** `home`: it belongs to the wall and drifts again when nothing is made. wall: drifting while nothing is made; past: rushing past the eye; hand: one of the forty; pick: taken by the AI. */
type Card = Plate & { home: boolean; role: 'wall' | 'past' | 'hand' | 'pick'; n: number; pick: number; mode: Essence; tex: Texture | null; ar: number; born: number; front: boolean };
type Spot = Pick<Plate, 'x' | 'y' | 'w' | 'h'>;
type Goal = Partial<Plate> & { v: number; };
/** What is happening, for the words that say it. A number: that pick has just been taken. */
export type Moment = '' | 'spreading' | 'choosing' | number | 'idea' | 'drawing' | 'checking' | 'redrawing';
/** `past`: the remixes made so far hang where the wall drifted. */
export type StagePhase = 'idle' | 'past' | 'run' | 'done';
type Heard = {
  /** `beside`: where the words begin when a tall picture stands in the middle (px from the left), else null. */
  moment(moment: Moment, beside: number | null): void;
  phase(phase: StagePhase): void;
  /** The kept remix being pointed at. */
  pointed(remix: PastRemix | null): void;
  /** A kept remix is about to be shown as it was when it was finished. */
  opened(remix: PastRemix): void;
  /** Where the finished picture stands (px), and where the words under its sources begin beside a tall one. */
  settled(picture: { left: number; top: number; width: number; height: number }, end: { left: number; top: number } | null): void;
};

const ESSENCE: Record<RemixKind, Essence> = { subject: 1, light: 2, composition: 3, colour: 4, mood: 4, treatment: 5 };
/** Colour lies underneath, then texture and subject; light and lines are added on top. */
const LAYERS: readonly Essence[] = [0, 4, 5, 1, 2, 3];
/** The golden angle spreads any number of cards evenly round the eye. */
const TURN = 2.39996;
const NEVER = Infinity, SEAT = .26, SEAT_STEP = .31;
const ease = (x: number) => x < 0 ? 0 : x > 1 ? 1 : x * x * (3 - 2 * x);
const NOWHERE: Plate = { x: 0, y: 0, z: 7, w: .1, h: .1, ry: 0, a: 0, lod: 1, k: 0, warp: 0 };

/** The whole scene: the wall drifts, forty cards are dealt, the taken ones line up, become what was taken, and turn into one picture. */
export class RemixStage {
  /** The source being pointed at, -1 for none. */
  hot = -1;
  private table: LightTable | null = null;
  private ring: PastRing | null = null;
  /** The kept remix that is shown, and whether its picture is still on its way there. */
  private kept: PastRemix | null = null; private arriving = false;
  private cards: Card[] = [];
  private phase: StagePhase = 'idle';
  private job: RemixJob | null = null;
  private began = 0; private now = 0; private spin = 0;
  private wide = 1; private high = 1; private asp = 1;
  /** When each thing shows. The AI's answers come in at their own pace; what is seen keeps an even one. */
  private times = { hand: NEVER, picks: [] as number[], idea: NEVER, write: NEVER };
  private picture: { url: string; tex: Texture | null; next: Texture | null; mixed: number; clear: number } | null = null;
  private final: Plate = { ...NOWHERE, z: LENS };
  private mouse = [0, 0]; private hands = new AbortController(); private frame = 0; private said = '';
  private captions: HTMLElement[] = []; private captionWidths: number[] = [];
  private readonly heard: Heard;
  private readonly canvas: HTMLCanvasElement;

  constructor(canvas: HTMLCanvasElement, heard: Heard) {
    this.canvas = canvas; this.heard = heard;
    try { this.table = LightTable.on(canvas); if (this.table) this.ring = new PastRing(this.table, remix => heard.pointed(remix)); } catch { /* The words and the finished picture still show. */ }
    const { signal } = this.hands, resized = new ResizeObserver(() => this.resize());
    resized.observe(canvas);
    signal.addEventListener('abort', () => resized.disconnect());
    canvas.addEventListener('pointermove', event => {
      const box = canvas.getBoundingClientRect(), x = (event.clientX - box.left) / box.width * 2 - 1, y = 1 - (event.clientY - box.top) / box.height * 2;
      this.mouse = [x, y];
      if (this.phase === 'past') this.ring!.move(x, y, event.movementX, event.movementY, [event.clientX, event.clientY]);
      if (this.phase === 'done') this.hot = this.picks.findIndex((_, at) => { const seat = this.seat(at); return Math.abs(x * this.asp - seat.x) < seat.w && Math.abs(y - seat.y) < seat.h; });
    }, { signal });
    // A material is as good as the words beside it: they lead to the page it came from.
    canvas.addEventListener('click', () => { if (this.phase === 'done') this.captions[this.hot]?.click(); }, { signal });
    canvas.addEventListener('pointerleave', () => { this.hot = -1; this.ring?.away(); }, { signal });
    canvas.addEventListener('pointerdown', event => { if (this.phase === 'past' && event.button === 0) { this.ring!.press(event.clientX, event.clientY); canvas.setPointerCapture(event.pointerId); } }, { signal });
    canvas.addEventListener('pointerup', () => { const remix = this.phase === 'past' && this.ring!.release(); if (remix) this.open(remix); }, { signal });
    canvas.addEventListener('pointercancel', () => { this.ring?.release(); }, { signal });
    canvas.addEventListener('wheel', event => { if (this.phase === 'past') this.ring!.wheel(event.deltaY); }, { signal, passive: true });
    this.resize();
    this.frame = requestAnimationFrame(this.tick);
  }
  /** The words under each pick, in the picks' order. */
  label(captions: HTMLElement[]) { this.captions = captions; if (this.phase === 'done') this.settle(); }
  close() { this.hands.abort(); cancelAnimationFrame(this.frame); this.table?.close(); this.table = null; }
  /** Without it the page shows the finished picture by itself. */
  get draws() { return !!this.table; }
  /** The left edge of the picture and its middle (px): what it is drawn with comes there. */
  get side() { const { x, y, w } = this.pictureSpot(); return { left: this.across(x - w), middle: this.down(y) }; }
  private get picks() { return this.cards.filter(card => card.role === 'pick').sort((a, b) => a.pick - b.pick); }

  private resize() {
    this.wide = this.canvas.clientWidth || 1; this.high = this.canvas.clientHeight || 1; this.asp = this.wide / this.high;
    this.table?.size(this.wide, this.high);
    if (this.ring) this.ring.asp = this.asp;
    if (this.phase === 'done') this.settle();
    // The words, and what stands beside the picture, find their places again.
    this.said = '';
  }
  private card(role: Card['role'], n: number, { width, height }: { width: number; height: number }): Card {
    return { ...NOWHERE, home: false, role, n, pick: -1, mode: 0, tex: null, ar: width / height, born: NEVER, front: false };
  }
  /** Reads a picture for a card; one that cannot be read stands as a plain sheet. */
  private async dress(card: Card, url: string, shape: Material) {
    const table = this.table;
    if (!table) { card.born = this.now; return; }
    const tex = await table.load(url).catch(() => null);
    if (this.table !== table || !this.cards.includes(card)) { if (tex) table.drop(tex); return; }
    if (!tex && card.tex) return;
    if (card.tex) table.drop(card.tex);
    card.tex = tex || table.blank(shape.width / shape.height); card.ar = card.tex.ar;
    if (card.born === NEVER) card.born = this.now;
  }
  /** What people liked, drifting behind the word. */
  wall(items: Material[]) {
    const cards = items.map((item, n) => ({ ...this.card(this.phase === 'idle' ? 'wall' : 'past', n, item), home: true }));
    this.cards.push(...cards);
    // A few at a time, from all over the page: it is there before they are.
    const waiting = cards.map((card, n) => () => this.dress(card, smallOf(items[n]!), items[n]!))
      .map((read, at) => ({ read, at: at * 37 % 101 })).sort((a, b) => a.at - b.at);
    for (let lane = 0; lane < 8; lane++) void (async () => { for (let next; (next = waiting.shift());) await next.read(); })();
  }

  private turnTo(phase: StagePhase) { this.phase = phase; this.hot = -1; this.said = ''; this.heard.phase(phase); }

  // ---------- the remixes made so far ----------
  /** The remixes that were kept, newest first. */
  remember(remixes: PastRemix[]) { this.ring?.set(remixes); }
  /** The wall steps back, and what was made of it rises in its place. */
  look() { if (this.phase !== 'idle' || !this.ring?.count) return; this.ring.enter(); this.turnTo('past'); }
  /** From the keyboard: the next one, the one before, or the one pointed at is opened. */
  step(by: number) { if (this.phase === 'past') this.ring!.step(by); }
  choose() { const remix = this.phase === 'past' && this.ring!.chosen; if (remix) this.open(remix); }
  /** The picture and its materials go from the ring to their places on the finished page. */
  private open(remix: PastRemix) {
    const { card: { tex, ar: _, asked: __, ...plate }, sources } = this.ring!.lift(remix), past = this.now - 60;
    this.kept = remix; this.arriving = true;
    this.job = asFinished(remix);
    this.times = { hand: past, picks: this.job.picks.map(() => past), idea: past, write: past };
    this.cards.push(...this.job.picks.map((pick, at) => {
      const item = this.job!.hand[at]!, { tex, x, y, z, w, h, ry, a } = sources[at]!, card: Card = { ...this.card('pick', at, item), x, y, z, w, h, ry, a, tex, pick: at, mode: ESSENCE[pick.kind], front: true };
      if (!tex) void Promise.resolve().then(() => this.dress(card, largeOf(item), item));
      return card;
    }));
    this.picture = { url: '', tex, next: null, mixed: 0, clear: tex ? 1 : 0 };
    Object.assign(this.final, plate);
    this.heard.opened(remix);
    this.finish();
    void this.paint(keptPicture(this.job.image!));
  }
  /** Puts the opened remix back among the others. */
  back() {
    const { kept, picture, picks } = this;
    if (!kept || this.phase !== 'done') return;
    if (picture?.next) { if (picture.tex) this.table!.drop(picture.tex); picture.tex = picture.next; }
    const { width, height } = kept.image;
    this.ring!.put(kept, { card: { ...this.final, tex: picture?.tex ?? null, ar: width / height, asked: !!picture?.tex }, sources: picks.map(({ x, y, z, w, h, ry, a, lod, k, warp, tex, ar }) => ({ x, y, z, w, h, ry, a, lod, k, warp, tex, ar, asked: !!tex })) });
    this.cards = this.cards.filter(card => card.role !== 'pick');
    this.picture = null; this.job = null; this.final.a = 0; this.kept = null; this.arriving = false;
    this.turnTo('past');
  }
  /** Back to the drifting wall. */
  rest() {
    if (this.phase === 'idle') return;
    this.clear('hand');
    this.turnTo('idle');
  }
  /** Takes everything off the table: it fades where it is (hand), or rushes past the eye (past). */
  private clear(role: 'hand' | 'past') {
    const { picture } = this;
    if (picture?.tex) this.cards.push({ ...this.card(role, 7, { width: picture.tex.ar, height: 1 }), ...this.final, k: 0, tex: picture.tex, born: 0 });
    if (picture?.next) this.table?.drop(picture.next);
    this.picture = null; this.job = null; this.final.a = 0; this.kept = null; this.arriving = false; this.ring?.leave();
    for (const card of this.cards) { card.role = card.home && role === 'hand' ? 'wall' : role; card.pick = -1; card.front = false; }
  }
  /** Begins at once, before the server has answered. */
  begin() {
    this.clear('past');
    this.began = this.now; this.times = { hand: NEVER, picks: [], idea: NEVER, write: NEVER };
    this.turnTo('run');
  }

  /** Follows a remix as far as it has come. */
  follow(job: RemixJob) {
    if (this.job && this.job.id !== job.id) this.begin();
    if (this.phase !== 'run') { if (!isRunning(job)) { if (job.status === 'complete' && this.phase === 'idle') this.show(job); return; } this.begin(); }
    const dealt = !!this.job?.hand.length, { times, now } = this;
    // Another AI took over and chooses anew: what the first one took goes back to the forty.
    if (this.job?.brain?.provider !== job.brain?.provider && times.picks.length) { times.picks = []; for (const card of this.picks) Object.assign(card, { role: 'hand', pick: -1, mode: 0, front: false }); }
    this.job = job;
    if (!dealt && job.hand.length) {
      times.hand = Math.max(now, this.began + .9);
      this.cards.push(...job.hand.map((item, n) => { const card = this.card('hand', n, item); void Promise.resolve().then(() => this.dress(card, smallOf(item), item)); return card; }));
    }
    job.picks.forEach((pick, at) => {
      if (at < times.picks.length) return;
      times.picks[at] = Math.max(now, (times.picks[at - 1] ?? times.hand + 1.4) + .85);
      this.take(pick, at);
    });
    if (times.idea === NEVER && job.idea && !['gathering', 'choosing'].includes(job.status)) times.idea = Math.max(now, (times.picks.at(-1) ?? now) + 1.1);
    if (job.image && this.picture?.url !== job.image.url) void this.paint(job.image.url);
  }
  private take(pick: RemixJob['picks'][number], at: number) {
    const card = this.cards.find(item => item.role === 'hand' && item.n === pick.n - 1 && item.pick < 0), item = this.job!.hand[pick.n - 1];
    if (!card || !item) return;
    Object.assign(card, { role: 'pick', pick: at, mode: ESSENCE[pick.kind] });
    void this.dress(card, largeOf(item), item);
  }
  private async paint(url: string) {
    const picture = this.picture ??= { url, tex: null, next: null, mixed: 0, clear: 0 }, table = this.table;
    picture.url = url;
    const loaded = await table?.load(url).catch(() => null);
    // The kept picture of the last remix may have been thrown away since.
    if (table && !loaded && this.phase === 'done' && this.picture === picture) { if (this.kept) this.back(); else this.rest(); return; }
    const tex = loaded ?? table?.blank(this.pictureShape) ?? null;
    if (this.picture !== picture || picture.url !== url) { if (tex) table?.drop(tex); return; }
    if (picture.tex) { picture.next = tex; picture.mixed = 0; return; }
    picture.tex = tex;
    this.times.write = Math.max(this.now, this.times.idea + 2.6);
  }
  /** The last remix, already finished when the page opens. */
  private show(job: RemixJob) {
    this.job = job;
    const past = this.now - 60;
    this.times = { hand: past, picks: job.picks.map(() => past), idea: past, write: past };
    this.cards.push(...job.picks.flatMap((pick, at) => {
      const item = job.hand[pick.n - 1]; if (!item) return [];
      const card = { ...this.card('pick', pick.n - 1, item), pick: at, mode: ESSENCE[pick.kind], z: LENS, front: true };
      void Promise.resolve().then(() => this.dress(card, largeOf(item), item));
      return [card];
    }));
    this.finish();
    this.cards.forEach(card => { if (card.role === 'pick') Object.assign(card, this.seat(card.pick)); });
    if (job.image) void this.paint(keptPicture(job.image));
  }
  private finish() { this.turnTo('done'); this.settle(); }

  // ---------- places (the page is 2 high) ----------
  private get pictureShape() {
    const { image, shape } = this.job ?? {};
    return image ? image.width / image.height : shape === 'portrait' ? .68 : shape === 'square' ? 1 : 1.46;
  }
  private get lying() { return this.pictureShape > 1.2; }
  private pictureSpot(): Spot {
    const ar = this.pictureShape;
    if (!this.lying) return { x: -.34, y: 0, w: .86 * ar, h: .86 };
    const h = Math.min(1.32, this.asp * 1.6 / ar);
    return { x: 0, y: .24, w: h * ar / 2, h: h / 2 };
  }
  /** The first `count` picks side by side, touching. */
  private row(at: number, count: number): Spot {
    const picks = this.picks.slice(0, count), sum = picks.reduce((all, card) => all + card.ar, 0), high = Math.min(.62, this.asp * 1.72 / sum);
    const before = picks.slice(0, at).reduce((all, card) => all + card.ar * high + .006, 0), w = picks[at]!.ar * high;
    return { x: before + w / 2 - sum * high / 2, y: .16, w: w / 2, h: high / 2 };
  }
  /** Where a source sits once the picture is finished: in a line under a wide one, in a column beside a tall one. */
  private seat(at: number): Spot {
    const spot = this.pictureSpot(), picks = this.picks, ar = picks[at]?.ar ?? 1;
    if (!this.lying) { const w = SEAT * Math.min(1, ar); return { x: spot.x + spot.w + .14 + w / 2, y: .73 - at * SEAT_STEP, w: w / 2, h: SEAT / 2 }; }
    const high = .2, px = 2 / this.high, widths = picks.map((card, n) => high * card.ar + (14 + (this.captionWidths[n] || 160) + (n < picks.length - 1 ? 46 : 0)) * px);
    const from = widths.slice(0, at).reduce((all, width) => all + width, 0) - widths.reduce((all, width) => all + width, 0) / 2;
    return { x: from + high * ar / 2, y: spot.y - spot.h - .2, w: high * ar / 2, h: high / 2 };
  }
  private across = (x: number) => (x / this.asp + 1) / 2 * this.wide;
  private down = (y: number) => (1 - y) / 2 * this.high;
  private measure() {
    const picks = this.picks, room = (this.wide * .93 - picks.reduce((all, card) => all + .1 * card.ar * this.high + 60, 0)) / Math.max(1, picks.length);
    this.captionWidths = this.captions.map(caption => {
      caption.style.width = 'max-content'; caption.style.maxWidth = Math.min(230, room) + 'px';
      const width = Math.ceil(caption.getBoundingClientRect().width / (this.canvas.getBoundingClientRect().width / this.wide || 1));
      caption.style.maxWidth = '';
      return width;
    });
  }
  private settle() {
    this.measure();
    const { x, y, w, h } = this.pictureSpot(), last = this.seat(this.picks.length - 1);
    this.heard.settled({ left: this.across(x - w), top: this.down(y + h), width: w * this.high, height: h * this.high },
      this.lying ? null : { left: this.across(x + w + .14), top: this.down(last.y - last.h - .09) });
  }

  // ---------- one frame ----------
  private goal(card: Card): Goal | null {
    const { times, now, phase } = this, still = motionReduced(), since = now - this.began;
    if (card.role === 'pick') {
      const shown = times.picks.filter(at => at <= now).length;
      if (card.pick < shown) {
        if (phase === 'done') return { ...this.seat(card.pick), z: LENS, a: this.hot < 0 || this.hot === card.pick ? 1 : .35, v: 7 };
        if (now < times.idea + .9) return { ...this.row(card.pick, shown), z: LENS, a: 1, k: ease((now - times.idea) / .7), v: 9 };
        const merged = ease((now - times.idea - .9) / 1.6), over = 1 - ease((now - times.write) / 1.4);
        return { ...this.pictureSpot(), z: LENS, a: (card.mode === 3 ? 1 - .62 * merged : card.mode === 2 ? 1 - .45 * merged : 1) * over, lod: merged * 1.6, k: 1, warp: still ? 0 : .1 + merged * .16, v: 3.2 };
      }
    }
    if (card.role === 'past') {
      const late = since - card.n % 80 * .012;
      if (late < 0) return null;
      if (still) return { a: 0, v: 6 };
      return { x: Math.cos(card.n * 2.4) * (1.1 + late * 1.5), y: Math.sin(card.n * 2.4) * (.8 + late), z: Math.max(.25, 3.4 - late * 3.6), w: .2 * card.ar, h: .2, a: late > .85 ? 0 : 1, v: 16 };
    }
    if (card.role === 'hand' && phase !== 'run' || card.role === 'wall' && phase !== 'idle' && phase !== 'past') return { a: 0, v: 6 };
    const wall = card.role === 'wall', behind = phase === 'past', count = wall ? this.cards.filter(item => item.role === 'wall').length : this.job?.hand.length || 40;
    const chosen = !wall && now > (times.picks[0] ?? NEVER) - .2, gone = !wall && now > times.idea + .3, dealing = wall ? 1 : Math.max(times.hand + card.n * .03, card.born);
    const deal = wall || still ? 1 : ease((now - dealing) / .7), up = ((card.n / count + this.spin * (wall ? .012 : .03)) % 1 + 1) % 1;
    const angle = card.n * TURN + this.spin * (wall ? .1 : .42), reach = behind ? 6.6 : wall || chosen ? 3.9 : 2.9, z = (behind ? 9.5 : wall ? 6.1 : chosen ? 6 : 4.95) - Math.cos(angle) * (behind ? 2 : reach);
    const near = (Math.cos(angle) + 1) / 2, ends = ease(up * 7) * ease((1 - up) * 7), size = (wall ? .29 : .36) * (card.ar > 1 ? .75 : 1);
    return {
      x: Math.sin(angle) * reach * deal, y: (.5 - up) * (behind ? 9 : wall ? 6.4 : chosen ? 5 : 3.7) * deal, z: z * deal + (1 - deal) * 7, w: size * card.ar, h: size, ry: Math.sin(angle) * .62 * (Math.cos(angle) > 0 ? 1 : .4),
      a: ends * (gone ? .05 : behind ? .035 : wall ? .1 + .3 * near : chosen ? .1 + .22 * near : .2 + .8 * near * near) * (wall ? 1 : ease((now - dealing) / .3)), lod: behind ? 2.5 : wall ? 1 : (1 - near) * 2.2 + (chosen ? 1 : 0), v: wall ? 3 : deal < 1 ? 14 : 7,
    };
  }
  private move(card: Card, step: number) {
    const goal = this.goal(card);
    if (!goal) { card.a -= card.a * step * 8; return; }
    // With motion reduced a card is where it belongs and only its light changes.
    const part = 1 - Math.exp(-step * goal.v), place = motionReduced() ? 1 : part;
    for (const key of ['x', 'y', 'z', 'w', 'h', 'ry'] as const) { const to = goal[key] ?? (key === 'ry' ? 0 : card[key]); card[key] += (to - card[key]) * place; }
    for (const key of ['a', 'lod', 'k', 'warp'] as const) card[key] += ((goal[key] ?? 0) - card[key]) * part;
    card.front = card.role === 'pick' && this.now >= (this.times.picks[card.pick] ?? NEVER);
  }
  private tick = (ms: number) => {
    this.frame = requestAnimationFrame(this.tick);
    const step = Math.min(.05, ms / 1000 - this.now), { phase, table, times } = this;
    this.now = ms / 1000;
    const since = this.now - this.began;
    if (!motionReduced()) this.spin += step * (phase === 'idle' ? 1 : since < 1.6 ? 3.2 - since * 1.3 : this.now > (times.picks[0] ?? NEVER) ? .45 : 1);
    for (const card of this.cards) this.move(card, step);
    this.cards = this.cards.filter(card => {
      const over = card.a < .004 && !card.home && (card.role === 'past' && since > 2.2 || card.role === 'hand' && phase !== 'run');
      if (over && card.tex) table?.drop(card.tex);
      return !over;
    });
    this.ring?.frame(step);
    this.canvas.style.cursor = phase === 'past' ? this.ring!.cursor : phase === 'done' && this.hot >= 0 ? 'pointer' : '';
    if (table) this.draw(table, step);
    this.advance();
    this.placeCaptions();
  };
  private draw(table: LightTable, step: number) {
    const { picture, final, now, times, phase, hot } = this, [mx, my] = this.mouse as [number, number];
    table.clear(now);
    for (const card of this.cards.filter(item => !item.front && item.tex && item.a > .004 && item.z > .2).sort((a, b) => b.z - a.z)) table.draw(card.tex!, { ...card, x: card.x - mx * .025 * card.z, y: card.y - my * .015 * card.z }, 0);
    this.ring?.draw(mx, my);
    const front = this.cards.filter(card => card.front && card.tex).sort((a, b) => LAYERS.indexOf(a.mode) - LAYERS.indexOf(b.mode));
    if (phase !== 'done') for (const card of front) table.draw(card.tex!, card, card.mode);
    if (picture?.tex && now >= times.write) {
      // It comes clear out of the noise its materials became; a picture being drawn once more goes half-way back into it.
      const waiting = this.job?.status === 'redrawing' && !picture.next, to = waiting ? .5 : 1;
      picture.clear += Math.sign(to - picture.clear) * Math.min(Math.abs(to - picture.clear), step / (waiting ? 2.4 : 2.6));
      if (phase === 'done') picture.clear = Math.min(1, picture.clear + step * 2);
      const clear = ease(picture.clear);
      const spot = this.pictureSpot(), flying = this.arriving && !motionReduced() ? 1 - Math.exp(-step * 6) : 1;
      for (const key of ['x', 'y', 'w', 'h'] as const) final[key] += (spot[key] - final[key]) * flying;
      final.z += (LENS - final.z) * flying; final.ry -= final.ry * flying;
      if (this.arriving && Math.abs(spot.h - final.h) + Math.abs(spot.x - final.x) + Math.abs(spot.y - final.y) < .001) this.arriving = false;
      Object.assign(final, { a: ease(picture.clear * 2.2), lod: 5.5 * (1 - clear), warp: motionReduced() ? 0 : .12 * (1 - clear), k: final.k + ((phase === 'done' && hot >= 0 ? 1 : 0) - final.k) * step * 9 });
      if (picture.next) { picture.mixed += step / 1.8; if (picture.mixed >= 1) { table.drop(picture.tex); Object.assign(picture, { tex: picture.next, next: null, mixed: 0 }); } }
      if (hot >= 0) this.lit = this.picks[hot]?.mode ?? 0;
      table.draw(picture.tex!, final, this.lit, picture.next, picture.mixed);
    }
    if (phase === 'done') for (const card of front) table.draw(card.tex!, card, 0);
  }
  private lit: Essence = 0;
  /** Moves on to the next thing when the last one has been seen, and says it. */
  private advance() {
    if (this.phase !== 'run') return;
    const { times, now, picture, job } = this, seen = times.picks.filter(at => at <= now).length;
    const drawn = this.table ? !!picture?.tex && !picture.next && now >= times.write && picture.clear >= 1 : !!picture && now >= times.write;
    if (job?.status === 'complete' && drawn) { this.finish(); return; }
    const moment: Moment = now < times.hand ? 'spreading' : !seen ? now < times.hand + 1.6 ? 'spreading' : 'choosing' : now < times.idea ? seen - 1
      : now < times.idea + 2.4 ? 'idea' : job?.status === 'redrawing' ? 'redrawing' : drawn && job?.status === 'checking' ? 'checking' : 'drawing';
    const spot = this.pictureSpot(), beside = !this.lying && now > times.idea + .9 ? this.across(spot.x + spot.w + .14) : null, said = `${moment}|${beside}`;
    if (said !== this.said) { this.said = said; this.heard.moment(moment, beside); }
  }
  private placeCaptions() {
    const { phase, times, now } = this, picks = this.picks;
    this.captions.forEach((caption, at) => {
      const card = picks[at], done = phase === 'done', shown = !!card && (done || phase === 'run' && now > (times.picks[at] ?? NEVER) + .25 && now < times.idea + 1.1);
      caption.classList.toggle('shown', shown); caption.classList.toggle('dim', done && this.hot >= 0 && this.hot !== at);
      if (!card || !shown) return;
      if (done) {
        const seat = this.seat(at), left = this.across(seat.x + seat.w) + 14;
        caption.style.width = (this.lying ? (this.captionWidths[at] || 160) + 2 : Math.min(300, this.wide - left - 46)) + 'px';
        caption.style.transform = `translate(${left}px,${this.down(seat.y)}px) translateY(-50%)`;
      } else {
        caption.style.width = Math.max(120, card.w * this.high - 16) + 'px';
        caption.style.transform = `translate(${this.across(card.x - card.w)}px,${this.down(card.y - card.h) + 14}px)`;
      }
    });
  }
}
