// The star, asked. It comes out of its corner and grows, thin light runs from it to what it looks at, the pictures it remembers go
// round it with their own light behind them, and what can be done stands on the light between a picture and the place it goes to.
import { css, html, LitElement, nothing } from 'lit';
import { repeat } from 'lit/directives/repeat.js';
import type { Change, Part } from '../../data/ask-star.ts';
import type { Earlier } from '../../data/image-assistance.ts';
import { koEn } from '../../../shared/i18n.js';
import { starBody, worn } from './body.ts';
import { base, motionReduced } from '../base.ts';
import { countText, EARLIER_PAGE, earlierNotes, loadEarlier, madeWhen, turnPage } from '../earlier-works.ts';
import type { EarlierShown } from '../earlier-works.ts';
import { pictureStrands } from '../strand-colours.ts';
import { starFriend } from './friend.ts';
import type { Done, StarHost, Use } from './host.ts';

type Point = [number, number];
type Bend = [Point, Point, Point, Point];
type Box = { x: number; y: number; right: number; bottom: number } | null;
type Boxes = Record<'words' | 'picture' | 'values', Box>;
type Going = EarlierShown & { colour: string; turn: number; born: number; near: number; left?: number; spot: Point; size: number };
type Offer = { id: string; label: unknown; title?: string; to: 'words' | 'picture' | 'values'; colour: string; run: () => void; point?: (on: boolean) => void };
const CALM = [0, 0, 0, 0, 0, 0, 0], SEEKING = [.9, .5, 0, 0, 0, 0, 0], FOUND = [.35, 0, 0, 0, .25, 0, .15], THOUGHT = [0, .35, 0, .45, 0, .3, 0];
const WIDE = 1080, HIGH = 660, SIDE = 230;
const mix = (a: number, b: number, t: number) => a + (b - a) * t, ease = (t: number) => 1 - (1 - Math.min(1, Math.max(0, t))) ** 3;
const inside = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));
const along = ([a, b, c, d]: Bend, t: number) => { const u = 1 - t; return [0, 1].map(i => u * u * u * a[i] + 3 * u * u * t * b[i] + 3 * u * t * t * c[i] + t * t * t * d[i]) as Point; };
const bend = (a: Point, d: Point): Bend => [a, [mix(a[0], d[0], .45), a[1]], [mix(a[0], d[0], .6), d[1]], d];
const GRAINS = Array.from({ length: 260 }, (_, at) => ({ turn: at * 2.399, off: (at * .618) % 1 - .5, light: (at * .37) % 1 }));
const short = (text: string) => text.length > 26 ? text.slice(0, 25) + '…' : text;

export class AskStar extends LitElement {
  static properties = { host: { attribute: false }, question: { state: true }, text: { state: true }, busy: { state: true }, rows: { state: true }, ring: { state: true }, on: { state: true }, changes: { state: true }, done: { state: true }, here: { state: true } };
  declare host: StarHost;
  declare question: string;
  declare text: string;
  declare busy: boolean;
  /** Everything that was found, and those of it that go round now. */
  declare rows: Earlier[];
  declare ring: Going[];
  /** The one held up. */
  declare on: string;
  declare changes: Change[];
  declare done: Done | null;
  /** It has come out: the words and the field may show. */
  declare here: boolean;
  #at = 0; #run?: AbortController; #life = new AbortController(); #frame = 0; #last = 0; #leaving = 0; #hover = 0; #turned = 0;
  #told = false; #pinned = false; #lit = ''; #grow = 0; #spin = 0; #reading = 0; #pulse = 0; #wrote = 0; #taking = false;
  #star = { x: 0, y: 0, r: 0 }; #home = { x: 0, y: 0, r: .1 };
  #draw?: ReturnType<typeof starBody>; #shape = [...CALM]; #want = CALM; #clock = .8; #flash = 0; #energy = 0; #lean: Point = [0, 0]; #toward: Point = [0, 0]; #drawn = 0; #starK = 0;
  #tones: Record<'look' | 'gold' | 'blue' | 'violet', string> = { look: '', gold: '', blue: '', violet: '' };
  constructor() { super(); this.question = this.text = this.on = ''; this.busy = this.here = false; this.rows = []; this.ring = []; this.changes = []; this.done = null; }

  // --- coming and going -------------------------------------------------------
  connectedCallback() {
    super.connectedCallback(); const { signal } = this.#life = new AbortController();
    this.#frame = requestAnimationFrame(this.#tick);
    window.addEventListener('pointermove', event => { const { x, y } = this.#onPage([this.#star.x, this.#star.y]); this.#toward = [Math.tanh((event.clientX - x) / 420), Math.tanh((event.clientY - y) / 420)]; }, { signal });
    this.host.talk.wake(); void this.#meet();
  }
  disconnectedCallback() { super.disconnectedCallback(); cancelAnimationFrame(this.#frame); this.#run?.abort(); this.#life.abort(); clearTimeout(this.#hover); }
  protected firstUpdated() {
    const { asked } = this.host, style = getComputedStyle(this), tone = (name: string) => style.getPropertyValue(name).trim();
    this.#tones = { look: tone('--star-look'), gold: tone('--star-gold'), blue: tone('--star-blue'), violet: tone('--star-violet') };
    const u = this.#unit, page = this.getBoundingClientRect(), z = page.width / this.offsetWidth || 1, from = asked?.from;
    this.#home = from?.width ? { x: (from.x + from.width / 2 - page.x) / z, y: (from.y + from.height / 2 - page.y) / z, r: from.width / z / (WIDE * u) } : { x: this.offsetWidth - 60 * u, y: this.offsetHeight * .64, r: .1 };
    this.#star = { ...motionReduced() ? this.#sky : this.#home };
    this.here = true; void this.updateComplete.then(() => this.focusField());
  }
  /** Back to its corner; the screen has its room again. */
  leave = () => {
    if (this.#leaving) return; this.#run?.abort(); this.busy = false; this.host.point(); this.#want = CALM;
    this.here = false; this.ring = []; this.on = ''; this.changes = []; this.#leaving = performance.now(); this.toggleAttribute('data-leaving', true);
    if (motionReduced()) this.host.gone(); else this.host.turned();
  };
  escape() { if (this.on) this.#free(); else this.leave(); }
  async #meet(force = false) { try { await this.host.talk.meet(this.#life.signal, force); } catch { /* Said when something is asked. */ } this.requestUpdate(); }

  // --- asking -------------------------------------------------------------------
  focusField() { this.#field?.focus({ preventScroll: true }); }
  get #field() { return this.renderRoot.querySelector<HTMLInputElement>('form input'); }
  #submit = (event: Event) => {
    event.preventDefault(); if (this.busy) { this.#run?.abort(); return; }
    const field = this.#field!, question = field.value.trim(); if (!question) return;
    field.value = ''; this.requestUpdate(); void this.#ask(question);
  };
  /** What it knows of the person is told on its own night. */
  #about = () => { this.leave(); void starFriend.about(); };
  #taste = () => { this.leave(); void starFriend.taste(); };
  async #ask(question: string) {
    const heard = starFriend.hears(question); if (heard) { this.leave(); return heard(); }
    const { host } = this, { talk } = host, { signal } = this.#run = new AbortController(), work = host.work(), canvas = host.canvas();
    if (talk.about(work ? work.kind + '/' + work.id : canvas)) { this.rows = []; this.ring = []; }
    const before = this.rows; this.#free(); this.done = null; this.changes = [];
    this.question = question; this.text = ''; this.busy = true; this.#pulse = performance.now(); this.#want = SEEKING;
    try {
      const seen = host.seen(), found = await talk.find(question, seen.words, canvas, signal), { items, near } = found, known = new Map([...before, ...items, ...near].map(item => [item.id, item]));
      // (What goes round already stays until it is known what is meant: "only the striped one" is about those.)
      if (items.length && !before.length) await this.#bring(items, signal);
      if (!talk.brain.id) await talk.meet(signal, true);
      if (!talk.brain.id) {
        if (before.length && items.length) await this.#bring(items, signal);
        return this.#tell(items.length ? koEn(`비슷한 그림을 ${items.length}장 찾았어요. AI를 연결하면 말로도 답할 수 있어요.`, `I found ${items.length} like that. With an AI connected I can answer in words too.`) : koEn('비슷한 그림을 찾지 못했어요. 말로 답하려면 설정에서 AI를 연결해 주세요.', 'I found nothing like that. Connect an AI in Settings to have an answer in words.'));
      }
      const answer = await talk.answer(question, seen, { found: [...new Set([...before.slice(0, 6), ...items].map(item => item.id))], near: near.map(item => item.id) }, { work, canvas }, signal);
      if (answer.show && talk.sees('found')) { const shown = answer.show.map(id => known.get(id)).filter(item => item !== undefined); await this.#bring(shown, signal); if (shown.length === 1 && !answer.changes?.length) this.#hold(shown[0].id, true); }
      this.changes = answer.changes || []; this.#want = this.changes.length ? THOUGHT : FOUND;
      this.#tell(found.status === 'busy' ? answer.reply + ' ' + koEn('(지금은 만드는 중이라 예전 그림은 찾지 못했어요.)', '(Something is being made, so I could not look at earlier pictures.)') : answer.reply);
    } catch (error) {
      if (signal.aborted) { this.text = ''; this.question = ''; this.#want = CALM; return; }
      const code = (error as { code?: string }).code; if (code === 'brain-changed') void this.#meet(true);
      this.#want = CALM; this.#tell(code === 'companion-busy' ? koEn('다른 창에서 답하는 중이에요. 끝나면 다시 물어봐 주세요.', 'I am answering in another window. Ask again when that is done.') : code === 'brain-changed' ? koEn('연결된 AI가 바뀌어 보내지 않았어요. 다시 물어봐 주세요.', 'The connected AI changed, so nothing was sent. Please ask again.') : koEn('지금은 답을 받지 못했어요. 다시 물어봐 주세요.', 'No answer came. Please ask again.'));
    } finally { if (this.#run?.signal === signal) { this.busy = false; this.#pulse = 0; } }
  }
  /** The words come in as they would be said. */
  #tell(text: string) { this.text = text; this.#wrote = motionReduced() ? -1 : performance.now(); }
  async #bring(items: Earlier[], signal: AbortSignal) {
    this.rows = items; this.#at = 0; await this.#page(0, signal);
  }
  async #page(at: number, signal = this.#life.signal) {
    const { rows } = this, shown = await loadEarlier(rows.slice(at, at + EARLIER_PAGE)); if (signal.aborted || rows !== this.rows) return;
    const now = performance.now(), still = this.ring.filter(row => !row.left), stay = new Map(still.map(row => [row.id, row]));
    this.#at = at; this.#free();
    if (shown.some(row => !stay.has(row.id))) { this.#flash = motionReduced() ? 0 : 1; }
    for (const row of still) if (!shown.some(item => item.id === row.id)) row.left = now;
    this.#spin = 0;
    this.ring = [...this.ring.filter(row => row.left), ...shown.map((row, at): Going => { const turn = Math.PI / 2 + at * 2 * Math.PI / shown.length, was = stay.get(row.id); return was ? Object.assign(was, { turn }) : { ...row, colour: pictureStrands(row.image, 3)[1], turn, born: now + at * 130, near: 0, spot: [this.#star.x, this.#star.y], size: 0 }; })];
  }
  #wheel = { passive: false, handleEvent: (event: WheelEvent) => { if (this.rows.length <= EARLIER_PAGE) return; event.preventDefault(); if (event.timeStamp - this.#turned < 420) return; this.#turned = event.timeStamp; void this.#page(turnPage(this.rows.length, this.#at, Math.sign(event.deltaY) || 1)); } };

  // --- the hands ------------------------------------------------------------------
  get #now() { return this.ring.find(row => row.id === this.on && !row.left); }
  /** `told`: the star itself holds it up, and its words stay. */
  #hold(id: string, told = false) { clearTimeout(this.#hover); if (this.on === id) return; this.on = id; this.#told = told; this.#pinned = told; this.#grow = 0; this.#lit = ''; }
  #free = () => { clearTimeout(this.#hover); this.on = ''; this.#pinned = this.#told = false; this.#lit = ''; };
  #enter = (id: string) => { clearTimeout(this.#hover); if (!this.#pinned) this.#hold(id); };
  #drop = () => { clearTimeout(this.#hover); if (!this.#pinned && !this.#taking) this.#hover = window.setTimeout(this.#free, 420); };
  #press = (id: string) => { if (this.on === id && this.#pinned) return this.#free(); this.on = id; this.#pinned = true; this.requestUpdate(); };
  async #use({ run }: Use) {
    if (this.#taking) return; this.#taking = true; this.requestUpdate();
    try { const done = await run(); if (done === 'leave') return this.leave(); if (done) { this.done = done; this.#free(); this.focusField(); } } finally { this.#taking = false; this.requestUpdate(); }
  }
  #change(change: Change) {
    const { host } = this, was = this.changes, done = host.change(change);
    this.#lit = ''; if (!done) { this.changes = was.filter(row => row !== change); return; }
    this.changes = was.filter(row => row !== change); this.done = { text: done.text, undo: () => { done.undo(); this.changes = was; } }; this.focusField();
  }
  #undo = () => { const { done } = this; this.done = null; done?.undo(); this.focusField(); };
  #offers(): Offer[] {
    const now = this.#now;
    if (now) return this.host.uses(now).map(use => ({ id: use.id, label: use.label, to: use.to, colour: now.colour, run: () => void this.#use(use) }));
    return this.changes.map((change, at) => {
      const words = change.what === 'words', name = change.what === 'lora' ? this.host.short(change.from) : change.what === 'steps' ? koEn('단계', 'Steps') : 'CFG';
      const label = words ? change.from ? html`<s>${short(change.from)}</s>${change.to}` : html`+ ${change.to}` : html`<s>${short(name)} ${change.was}</s>${change.to}`;
      return { id: 'change' + at, label, title: words ? change.to : `${name} ${change.to}`, to: words ? 'words' : 'values', colour: this.#tones.look, run: () => this.#change(change), point: on => this.host.point(on ? change : undefined) };
    });
  }

  // --- where everything stands --------------------------------------------------------
  /** A part of the scene as it was drawn, 1920 by 1080. */
  get #unit() { return Math.min(this.offsetWidth / 1920, this.offsetHeight / 1080) || 1; }
  get #sky() { return { x: this.offsetWidth * .771, y: Math.max(this.offsetHeight * .311, 210 * this.#unit), r: 1 }; }
  #onPage([x, y]: Point) { const page = this.getBoundingClientRect(), z = page.width / this.offsetWidth || 1; return { x: page.x + x * z, y: page.y + y * z }; }
  #boxes(): Boxes {
    const page = this.getBoundingClientRect(), z = page.width / this.offsetWidth || 1, marks = this.host.marks();
    return Object.fromEntries((['words', 'picture', 'values'] as const).map(part => { const box = marks[part]?.getBoundingClientRect(); return [part, box?.width ? { x: (box.x - page.x) / z, y: (box.y - page.y) / z, right: (box.right - page.x) / z, bottom: (box.bottom - page.y) / z } : null]; })) as Boxes;
  }
  #sees(part: Part) { const { host } = this; return host.talk.sees(part) && (part !== 'picture' || host.talk.brain.sees); }

  // --- the light -------------------------------------------------------------------------
  #tick = (now: number) => {
    this.#frame = requestAnimationFrame(this.#tick); if (!this.hasUpdated || document.hidden) return;
    const still = motionReduced(), dt = Math.min(250, now - this.#last), u = this.#unit, sky = this.#sky, to = this.#leaving ? this.#home : sky, k = still ? 1 : 1 - Math.exp(-dt / (this.#leaving ? 75 : 230)), star = this.#star; this.#last = now;
    for (const key of ['x', 'y', 'r'] as const) star[key] = mix(star[key], to[key], k);
    if (this.#leaving && now - this.#leaving > 380) return this.host.gone();
    this.#reading = still ? Number(!this.#leaving) : mix(this.#reading, this.#leaving ? 0 : 1, 1 - Math.exp(-dt / (this.#leaving ? 60 : 420)));
    this.#grow = this.on ? still ? 1 : Math.min(1, this.#grow + dt / 420) : 0;
    this.#write(now); this.#body(now, u, still);
    const air = this.renderRoot.querySelector<HTMLCanvasElement>('.air')!, pen = air.getContext('2d')!, W = this.offsetWidth, H = this.offsetHeight, k2 = Math.min(devicePixelRatio, 2560 / W);
    if (air.width !== Math.round(W * k2) || air.height !== Math.round(H * k2)) { air.width = Math.round(W * k2); air.height = Math.round(H * k2); }
    pen.setTransform(k2, 0, 0, k2, 0, 0); pen.clearRect(0, 0, W, H);
    const boxes = this.#boxes(), rx = 345 * u, ry = 122 * u, middle: Point = [sky.x, sky.y + 30 * u], thread = (run: Bend, colour: string, how: Partial<{ strength: number; width: number; full: number; light: number; back: boolean }> = {}) => this.#thread(pen, run, colour, u, still ? 0 : now, how);
    const edge = 118 * star.r * u;
    if (this.#reading > .05 && !this.on && !this.changes.length) for (const part of ['words', 'picture', 'values'] as const) {
      const box = boxes[part]; if (!box || !this.#sees(part)) continue;
      const from: Point = [star.x - edge * .5, star.y + edge * .2], end: Point = [box.right + 8, (box.y + box.bottom) / 2];
      thread(part === 'values' ? [from, [mix(star.x, end[0], .4), star.y + 20 * u], [mix(star.x, end[0], .3), end[1]], end] : bend(from, end), this.#tones.look, { strength: .2 * this.#reading, full: this.#reading, back: true, light: this.busy && now - this.#pulse < 60_000 ? 1 : .25 });
    }
    const going = this.ring.filter(row => !row.left || now - row.left < 700);
    if (going.length !== this.ring.length) this.ring = going;
    if (going.length) this.#orbit(pen, going, middle, rx, ry, u, now, still);
    if (!this.on && going.length > 1 && !still) this.#spin += dt * .00016;
    this.#place(going, middle, rx, ry, u, now, dt, still);
    this.#offered(boxes, thread, u, star, edge);
  };
  #body(now: number, u: number, still: boolean) {
    const canvas = this.renderRoot.querySelector<HTMLCanvasElement>('.star')!, star = this.#star, k = inside(u * devicePixelRatio, .75, 2) * (worn() ? Math.min(1, Math.ceil(star.r * 4) / 4) : 1);
    canvas.style.transform = `translate(${star.x - WIDE * u / 2}px,${star.y - HIGH * u / 2}px) scale(${star.r})`;
    const dt = Math.min(85, now - this.#drawn); if (dt < 30 || still && this.#starK === k && this.#drawn) return; this.#drawn = now;
    const pen = canvas.getContext('2d')!; this.#draw ||= starBody(pen);
    if (this.#starK !== k) { this.#starK = k; canvas.width = WIDE * k; canvas.height = HIGH * k; pen.setTransform(3 * k, 0, 0, 3 * k, WIDE * k / 2, HIGH * k / 2); }
    const own = this.host.asked?.shape || CALM;
    this.#shape = this.#shape.map((value, at) => value + (inside(own[at] * .5 + this.#want[at], -1, 1) - value) * (still ? 1 : .06));
    this.#flash *= .95; this.#energy += (Number(this.busy) - this.#energy) * .1; this.#lean = this.#lean.map((value, at) => value + (this.#toward[at] - value) * .1) as Point; this.#clock += dt * (this.busy ? .0026 : .001);
    this.#draw!(this.#clock, this.#energy, still ? 0 : this.#lean[0], still ? 0 : this.#lean[1], worn() ? inside((.5 - star.r) / .35, 0, 1) : Number(star.r < .5), 0, this.#shape, this.#flash);
  }
  /** An orbit is dust and light, not a drawn line; every picture trails its own colour. */
  #orbit(pen: CanvasRenderingContext2D, ring: Going[], [cx, cy]: Point, rx: number, ry: number, u: number, now: number, still: boolean) {
    const { gold, blue, violet } = this.#tones, shown = Math.min(1, still ? 1 : (now - ring[0].born) / 900) * (this.on ? .35 : 1);
    pen.globalCompositeOperation = 'lighter';
    for (const grain of GRAINS) {
      const turn = grain.turn + this.#spin * .8, wide = 1 + grain.off * .09, near = (Math.sin(turn) + 1) / 2;
      pen.fillStyle = grain.light > .6 ? gold : grain.light > .3 ? blue : violet; pen.globalAlpha = Math.max(0, shown) * (.1 + .5 * near * grain.light);
      pen.beginPath(); pen.arc(cx + Math.cos(turn) * rx * wide, cy + Math.sin(turn) * ry * wide, (.5 + 1.1 * grain.light * (.5 + near)) * Math.max(.8, u), 0, 7); pen.fill();
    }
    if (ring.length > 1) for (const row of ring) {
      if (row.left) continue; const out = still ? 1 : ease((now - row.born) / 900); pen.strokeStyle = row.colour;
      for (let part = 0; part < 44; part += 1) {
        const turn = row.turn + this.#spin - .12 - part * .022, near = (Math.sin(turn) + 1) / 2;
        pen.globalAlpha = shown * out * (1 - part / 44) ** 1.4 * (.3 + .7 * near); pen.lineWidth = (.8 + 2.6 * near) * (1 - part / 50) * Math.max(.8, u);
        pen.beginPath(); pen.moveTo(cx + Math.cos(turn) * rx * out, cy + Math.sin(turn) * ry * out); pen.lineTo(cx + Math.cos(turn - .023) * rx * out, cy + Math.sin(turn - .023) * ry * out); pen.stroke();
      }
    }
    pen.globalCompositeOperation = 'source-over'; pen.globalAlpha = 1;
  }
  #place(ring: Going[], [cx, cy]: Point, rx: number, ry: number, u: number, now: number, dt: number, still: boolean) {
    const alone = ring.filter(row => !row.left).length === 1;
    for (const row of ring) {
      const button = this.renderRoot.querySelector<HTMLElement>(`.pic[data-id="${CSS.escape(row.id)}"]`); if (!button) continue;
      const held = row.id === this.on, out = still ? 1 : ease((now - row.born) / 900), turn = row.turn + this.#spin, near = (Math.sin(turn) + 1) / 2;
      row.near = still ? Number(held) : mix(row.near, held ? 1 : 0, 1 - Math.exp(-dt / 130));
      let x = cx + Math.cos(turn) * rx * out, y = cy + Math.sin(turn) * ry * out, size = (.5 + .34 * near) * out, seen = (.6 + .4 * near) * (this.on && !held ? .3 : 1) * Math.min(1, out * 2);
      if (alone && !row.left) { size = .74 * out; y = mix(cy, cy + 134 * u, out); }
      x = mix(x, cx, row.near); y = mix(y, cy + 122 * u, row.near); size = mix(size, 1.22, row.near); seen = mix(seen, 1, row.near);
      if (row.left) { const gone = still ? 1 : ease((now - row.left) / 700); y += 160 * u * gone; seen *= 1 - gone; size *= 1 - .4 * gone; }
      row.spot = [x, y]; row.size = size;
      const w = SIDE * u * Math.sqrt(inside(row.ratio, .5, 2)), h = w / row.ratio;
      Object.assign(button.style, { width: w + 'px', height: h + 'px', transform: `translate(${x - w / 2}px,${y - h / 2}px) scale(${size})`, opacity: String(seen), zIndex: held ? 'var(--layer-star-held)' : Math.sin(turn) > -.15 || alone ? 'var(--layer-star-front)' : 'var(--layer-star-back)' });
    }
  }
  #offered(boxes: Boxes, thread: (run: Bend, colour: string, how?: object) => void, u: number, star: { x: number; y: number }, edge: number) {
    const now = this.#now, low = this.renderRoot.querySelector<HTMLElement>('.low')!, offers = this.#offers(), rank = { words: 0, picture: 0, values: 0 }, step = 52; let above = 0; const many = { words: 0, picture: 0, values: 0 }; for (const { to } of offers) many[to] += 1;
    for (const { id, to, colour } of offers) {
      const pill = this.renderRoot.querySelector<HTMLElement>(`.pill[data-id="${id}"]`), box = boxes[to] || boxes.picture || boxes.words; if (!pill || !box) continue;
      const nth = rank[to]++, half = pill.offsetWidth / 2, beside = Math.max(box.right, to === 'picture' && boxes.words?.right || 0), x = inside(Math.max(this.offsetWidth * .526, Math.min(beside + half + 24, this.offsetWidth * .6), to === 'picture' ? beside + half + 12 : 0), half + 12, (to === 'picture' ? this.#sky.x : low.offsetLeft - low.offsetWidth / 2 - 12) - half), middle = (box.y + box.bottom) / 2;
      const y = to === 'words' ? box.y - 25 - above - pill.offsetHeight / 2 : middle + (nth - (many[to] - 1) / 2) * (to === 'picture' ? Math.max(step, 140 * u) : step);
      if (to === 'words') above += pill.offsetHeight + 10;
      pill.style.translate = `${x - half}px ${y - pill.offsetHeight / 2}px`;
      const lit = this.#lit === id, how = { strength: lit ? .95 : .5, width: lit ? 2.6 : 1.5 }, at: Point = [x, y];
      const end: Point = to === 'words' ? [mix(box.x, box.right, .4), box.y + 6] : [box.right + 6, to === 'picture' ? inside(y, box.y + 10, box.bottom - 10) : middle];
      const from: Point = now ? [now.spot[0] - SIDE * u * Math.sqrt(inside(now.ratio, .5, 2)) / 2 * now.size, now.spot[1] + (y - now.spot[1]) * .16] : [star.x - edge * .5, star.y + 40 * u];
      thread(bend(from, at), colour, { ...how, full: now ? this.#grow : 1 });
      if (!now || this.#grow >= 1) thread(to === 'words' ? [at, [mix(x, end[0], .6), y], [end[0], y], end] : bend(at, end), colour, how);
    }
  }
  #thread(pen: CanvasRenderingContext2D, run: Bend, colour: string, u: number, now: number, { strength = .5, width = 1.5, full = 1, light = 1, back = false }) {
    pen.strokeStyle = colour; pen.lineWidth = width * Math.max(.8, u); let last = run[0];
    for (let part = 0; part < 54; part += 1) {
      const at = part / 54; if (at > full) break;
      const wave = (now / 1700 + run[0][1] * .0017) % 1.4 - .2, near = now ? Math.max(0, 1 - Math.abs((back ? 1 - at : at) - wave) * 7) : 0, next = along(run, at + 1 / 54);
      pen.globalAlpha = Math.min(1, strength * Math.sin(Math.PI * Math.min(1, .12 + at)) ** .35 + near * light); pen.beginPath(); pen.moveTo(...last); pen.lineTo(...next); pen.stroke(); last = next;
    }
    pen.globalAlpha = 1;
  }
  #write(now: number) {
    const line = this.renderRoot.querySelector<HTMLElement>('.words'); if (!line) return;
    const shown = this.#wrote < 0 ? this.text : this.text.slice(0, Math.floor((now - this.#wrote) / 20)); if (line.textContent !== shown) line.textContent = shown;
  }

  // --- what is seen -------------------------------------------------------------------------
  protected updated() { if (!this.#wrote || !this.text) this.renderRoot.querySelector('.words')?.replaceChildren(); }
  #say() {
    const now = this.#now, { rows } = this;
    if (now && !this.#told) { const { name, how } = this.host.named(now), notes = earlierNotes(now); return html`<div class="made"><b>${name}</b>${how}<br>${madeWhen(now.at)}${notes ? html` · ${notes}` : nothing}</div>`; }
    if (!this.question) return html`<div class="talk"><p>${koEn('이 화면을 같이 보고 있어요. 무엇이든 물어보세요.', 'I am looking at this screen with you. Ask me anything.')}</p><button type="button" class="more" @click=${this.#about}>${koEn('나에 대해 뭘 알아?', 'What do you know about me?')}</button><button type="button" class="more" @click=${this.#taste}>${koEn('넌 뭘 좋아해?', 'What do you like?')}</button></div>`;
    return html`<div class="talk"><small>${this.question}</small><p aria-hidden="true" class="words"></p><span class="heard" role="status">${this.busy ? '' : this.text}</span>
      ${rows.length > EARLIER_PAGE && !this.busy ? html`<button type="button" class="more" @click=${() => void this.#page(turnPage(rows.length, this.#at, 1))}>${countText(this.#at, Math.min(EARLIER_PAGE, rows.length - this.#at), rows.length)}</button>` : nothing}</div>`;
  }
  #looks() {
    const { talk } = this.host, { brain } = talk, parts: [Part, string, boolean][] = [['words', koEn('글', 'words'), Boolean(this.host.words().trim())], ['picture', koEn('그림', 'picture'), brain.sees && Boolean(this.host.picture())], ['values', koEn('모델과 값', 'model and values'), true], ['found', koEn('찾은 그림의 글', 'words of found pictures'), true]];
    if (!brain.met) return html`<p class="looks">&nbsp;</p>`;
    if (!brain.id) return html`<p class="looks">${koEn('연결된 AI가 없어 예전 그림만 찾아요.', 'No AI is connected, so I only look for earlier pictures.')}</p>`;
    return html`<p class="looks" title=${koEn('꺼 둔 것은 AI에 보내지 않아요.', 'What is off is not sent to the AI.')}>${brain.name ? koEn(`${brain.name}에게 보이는 것`, `${brain.name} is shown`) : koEn('이 PC의 AI와 보는 것', 'The AI on this PC is shown')}
      ${parts.filter(([, , there]) => there).map(([part, name]) => html`<button type="button" aria-pressed=${talk.sees(part)} @click=${() => { talk.turn(part); this.requestUpdate(); }}>${name}</button>`)}</p>`;
  }
  render() {
    const now = this.#now;
    return html`<div class="sky"></div><canvas class="star" aria-hidden="true"></canvas><canvas class="air" aria-hidden="true"></canvas>
      <section role="dialog" aria-label=${koEn('별에게 물어보기', 'Ask the star')} @wheel=${this.#wheel} @keydown=${this.#key}>
        ${repeat(this.ring, row => row.id, row => html`<button type="button" class="pic" data-id=${row.id} ?data-held=${row.id === this.on} ?inert=${Boolean(row.left)} aria-label=${koEn(`${this.host.named(row).name}로 만든 예전 그림`, `Earlier picture made with ${this.host.named(row).name}`)}
          @pointerenter=${() => this.#enter(row.id)} @pointerleave=${this.#drop} @focus=${() => this.#enter(row.id)} @click=${() => this.#press(row.id)}><img src=${row.image.src} alt="" draggable="false"></button>`)}
        ${this.here ? repeat(this.#offers(), offer => (now?.id || '') + offer.id, offer => html`<button type="button" class="pill" data-id=${offer.id} title=${offer.title || nothing} style="--tint:${offer.colour}" ?disabled=${this.#taking}
          @pointerenter=${() => { clearTimeout(this.#hover); this.#lit = offer.id; offer.point?.(true); }} @pointerleave=${() => { this.#lit = ''; offer.point?.(false); if (this.on) this.#drop(); }} @focus=${() => { this.#lit = offer.id; }} @blur=${() => { this.#lit = ''; }} @click=${offer.run}>${offer.label}</button>`) : nothing}
        <div class="low">${this.#say()}
          <form @submit=${this.#submit}><input maxlength="2000" autocomplete="off" aria-label=${koEn('별에게 묻기', 'Ask the star')} placeholder=${koEn('무엇이든 물어보세요', 'Ask me anything')} ?disabled=${!this.here}><button aria-label=${this.busy ? koEn('그만', 'Stop') : koEn('묻기', 'Ask')}>${this.busy ? '■' : '↑'}</button></form>
          ${this.#looks()}
          ${this.done ? html`<p class="done" role="status">${this.done.text}<button type="button" @click=${this.#undo}>${koEn('되돌리기', 'Undo')}</button></p>` : nothing}</div>
        <button type="button" class="close" title="Esc" @click=${this.leave}>${koEn('닫기', 'Close')}</button>
      </section>`;
  }
  #key = (event: KeyboardEvent) => { event.stopPropagation(); if (event.key === 'Escape' && !event.isComposing) { event.preventDefault(); this.escape(); } };

  static styles = [base, css`
    :host { container-type: size; position: absolute; inset: 0; z-index: var(--layer-star); isolation: isolate; overflow: hidden; pointer-events: none; font-size: var(--font-size-15); line-height: 1.55; color: var(--star-ink); }
    section { display: contents; }
    button { padding: 0; border: 0; background: none; color: inherit; font: inherit; cursor: pointer; }
    .sky { position: absolute; inset: 0; background: radial-gradient(46% 62% at 77% 40%, var(--star-night), transparent 72%); }
    canvas { position: absolute; left: 0; top: 0; }
    .air { width: 100%; height: 100%; z-index: var(--layer-star-light); }
    .star { width: calc(min(100cqw / 1920, 100cqh / 1080) * 1080); height: calc(min(100cqw / 1920, 100cqh / 1080) * 660); z-index: var(--layer-star-light); mix-blend-mode: screen; will-change: transform; }
    .pic { position: absolute; left: 0; top: 0; padding: 0; overflow: hidden; border-radius: var(--radius-18); pointer-events: auto; will-change: transform; }
    .pic[data-held] { box-shadow: var(--star-lift); }
    .pic img { display: block; width: 100%; height: 100%; object-fit: cover; }
    .pill { position: absolute; left: 0; top: 0; z-index: var(--layer-star-held); width: max-content; max-width: min(400px, 27cqw); min-height: 42px; padding: 8px 19px; border: 1px solid color-mix(in srgb, var(--tint) 60%, transparent); border-radius: var(--radius-24); background: var(--star-pill); font-weight: var(--weight-medium); line-height: 1.4; text-align: left; word-break: keep-all; overflow-wrap: anywhere; pointer-events: auto; transition: background var(--duration-fast), color var(--duration-fast); }
    .pill:is(:hover, :focus-visible):enabled { background: var(--tint); color: var(--star-ground); }
    .pill s { margin-right: 8px; opacity: .55; font-weight: var(--weight-regular); }
    .low { position: absolute; left: 77.1%; top: max(58.5%, 330px); bottom: 24px; width: min(580px, 40cqw); translate: -50% 0; z-index: var(--layer-star-front); display: flex; flex-direction: column; align-items: center; gap: 14px; text-align: center; transition: opacity .35s; }
    .talk, .made { width: 100%; max-height: calc(100% - 128px); min-height: min(156px, 100% - 128px); display: flex; flex-direction: column; align-items: center; justify-content: safe center; overflow: hidden auto; scrollbar-width: none; pointer-events: auto; }
    .talk small { display: block; margin-bottom: 10px; color: var(--star-soft); font-size: var(--font-size-15); overflow-wrap: anywhere; }
    p { margin: 0; }
    .talk p { font-size: var(--font-size-star); font-weight: var(--weight-medium); letter-spacing: -.015em; line-height: 1.55; word-break: keep-all; overflow-wrap: anywhere; text-wrap: balance; }
    .heard { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
    .more { margin-top: 8px; color: var(--star-soft); pointer-events: auto; }
    .more:hover { color: var(--star-lit); }
    .made { color: var(--star-soft); }
    .made b { display: block; color: var(--star-ink); font-size: var(--font-size-20); font-weight: var(--weight-medium); overflow-wrap: anywhere; }
    .done { color: var(--star-soft); pointer-events: auto; }
    .done button { margin-left: 12px; color: var(--star-ink); font-weight: var(--weight-medium); }
    .done button:hover { color: var(--color-accent); }
    form { flex: none; position: relative; width: min(560px, 100%); height: 58px; border-radius: var(--radius-pill); background: var(--star-field); pointer-events: auto; }
    form input { width: 100%; height: 100%; padding: 0 68px 0 28px; border: 0; background: none; color: inherit; font: inherit; font-size: var(--font-size-16); }
    form input:focus-visible { outline: 0; } /* The round field lights up instead. */
    form input::placeholder { color: var(--star-soft); }
    form:focus-within { box-shadow: var(--star-ring); }
    form button { position: absolute; right: 7px; top: 7px; width: 44px; height: 44px; border-radius: 50%; background: var(--star-look); color: var(--star-ground); font-size: var(--font-size-18); font-weight: var(--weight-bold); }
    .looks { color: var(--star-soft); font-size: var(--font-size-14); pointer-events: auto; }
    .looks button { padding: 3px min(9px, .55cqw); border-radius: var(--radius-pill); color: var(--star-lit); transition: background var(--duration-fast), color var(--duration-fast); }
    .looks button:hover { background: color-mix(in srgb, var(--star-look) 14%, transparent); }
    .looks button[aria-pressed=false] { color: var(--star-off); text-decoration: line-through; }
    .close { position: absolute; right: 30px; top: 24px; z-index: var(--layer-star-held); padding: 8px 17px; border-radius: var(--radius-pill); background: var(--star-field); font-weight: var(--weight-medium); pointer-events: auto; }
    .close:hover { color: var(--color-accent); }
    :host([data-leaving]) :is(.sky, .low, .close) { opacity: 0; transition: opacity .2s; animation: none; pointer-events: none; }
    @keyframes star-night { from { opacity: 0; } }
    @keyframes star-pill { from { opacity: 0; scale: .9; } }
    @container style(--motion:full) {
      .sky, .low, .close { animation: star-night .8s .15s var(--ease-motion) backwards; }
      .pill { animation: star-pill .4s .15s var(--ease-motion) backwards; }
    }
  `];
}
customElements.define('awiw-ask-star', AskStar);
declare global { interface HTMLElementTagNameMap { 'awiw-ask-star': AskStar } }
