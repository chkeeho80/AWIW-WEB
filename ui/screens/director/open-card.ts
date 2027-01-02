// A card made by hand, opened: what it shows stands large in the middle, what it is made of flies in from the left, its words and
// values are on the right, its takes below, and what is made from it at the far right. The board waits behind, out of focus.
import { html } from 'lit';
import { keyed } from 'lit/directives/keyed.js';
import { repeat } from 'lit/directives/repeat.js';
import type { Card, Take, Wire } from '../../data/director-types.ts';
import type { EngineCatalog, Person } from '../../data/director-board.ts';
import { momentUrl, shownTake, takeShown } from '../../data/director-board.ts';
import { DIRECT_ROLES, kindOf } from '../../../shared/canvas-direct.js';
import { base, deepFocus, emit, motionReduced } from '../../parts/base.ts';
import { closeBeside } from '../../parts/press-beside.ts';
import { changeALittle, chooseModelFor, DIRECT_KINDS, editorOf, hasVoice, isSound, makerOf, materials, modelIn, nameOf, outOfDate, plannedSize, rolesOf, say, stopping, unitOf, useOf, valuesOf, weavesWords } from './direct.ts';
import type { DirectKind, Material } from './direct.ts';
import { CardStar } from './ask.ts';
import { EarlierHere, earlierStyles } from './earlier.ts';
import { JoinClock, joinLook, pictureIn, sameBare, showPart, takeLook } from './join-clock.ts';
import { carryWords, FilmWords } from './join-words.ts';
import { joinTall } from './join-line.ts';
import { openStyles, sideStyles } from './open-card-styles.ts';
import { Framing } from './framing.ts';
import { Painting } from './painting.ts';
import { DeskPart, deskStyles } from './part.ts';
import { facesOf, personShows, picturesOf, shaping, twoOf } from './person-view.ts';
import type { Tab } from './person-view.ts';
import type { Bend, Box } from './surface.ts';
import { Threads } from './threads.ts';
import type { Thread } from './wires.ts';
import { largerName, smallerOf } from './larger.ts';
import './caption-script.ts';
import './open-side.ts';
import './sheet.ts';
import './since.ts';
import './time-line.ts';
import type { CanvasWeave } from './weave.ts';
import './weave.ts';
import { tr } from './words.ts';
import { starFriend } from '../../parts/star/friend.ts';

/** Room the app's side menu stands in, in parts of the screen. */
const SIDE = 5;
/** How large a card is beside the star. */
const ASIDE = .8;
const EASE = 'cubic-bezier(.2, .85, .2, 1)', put = (box: Box) => `left:${box.x}px;top:${box.y}px;width:${box.w}px;height:${box.h}px`;
type Words = HTMLElement & { focusWords(): void };

export class OpenCard extends DeskPart {
  static properties = { over: { state: true }, choosing: { state: true }, peeking: { type: Boolean, reflect: true }, unfolding: { state: true }, width: { state: true }, height: { state: true }, catalog: { state: true }, media: { state: true }, planning: { state: true }, tab: { state: true }, people: { state: true }, scripting: { state: true }, nearer: { state: true } };
  /** The take the pointer rests on: the card is read as it was made then. */
  declare over: Take | null;
  /** What to put in is being chosen. */
  declare choosing: boolean;
  declare peeking: boolean;
  declare unfolding: boolean;
  declare width: number;
  declare height: number;
  declare catalog: EngineCatalog | null;
  /** The video or the sound in the big frame, which the line of time plays. */
  declare media: HTMLMediaElement | null;
  /** The next length is being set, though something is made already. */
  declare planning: boolean;
  /** A joined film is seen as it would be made now, not as it was made. */
  /** A new face, or one of the characters kept in the app. */
  declare tab: Tab;
  declare people: Person[] | null;
  /** The captions of a film are being written. */
  declare scripting: boolean;
  /** What was made larger is looked at closely ('near'), or what it was before ('was'). */
  declare nearer: '' | 'near' | 'was';
  static styles = [base, deskStyles, sideStyles, openStyles, earlierStyles];
  readonly #painting = new Painting(() => this.requestUpdate());
  readonly #framing = new Framing(() => { const clock = this.#clock; if (clock?.whole && !this.#framing.on) { clock.whole = ''; clock.told(); } this.requestUpdate(); });
  /** Something is being marked on the picture. */
  get #marking() { return this.#painting.on || this.#framing.on; }
  readonly #size = new ResizeObserver(() => { this.width = this.offsetWidth; this.height = this.offsetHeight; });
  #threads?: Threads; #lights?: Threads; #earlier?: EarlierHere; #star!: CardStar; #clock?: JoinClock;
  #id = ''; #found = ''; #making = false; #since = ''; #before?: string;
  constructor() { super(); this.over = null; this.catalog = null; this.media = null; this.people = null; this.tab = 'new'; this.scripting = false; this.nearer = ''; this.width = 0; this.height = 0; closeBeside(this, () => { deepFocus()?.blur(); this.shut(); }, event => { const at = event.composedPath()[0]; return at === this || at instanceof Element && at.matches('.all, .uses, .takes'); }, () => this.#chose || this.#marking || Boolean(this.#star.speaking)); }
  protected get live() { return Boolean(this.#card); }
  get #card(): Card { return this.desk.view.card(this.desk.opened)!; }
  connectedCallback() { super.connectedCallback(); this.#size.observe(this); this.width = this.offsetWidth; this.height = this.offsetHeight; addEventListener('pointerdown', this.#outside, true); this.addEventListener('input', this.#wrote);
    this.#earlier = new EarlierHere({ desk: this.desk, card: () => this.#card, root: () => this.renderRoot as ShadowRoot, repaint: () => this.requestUpdate(), drawn: () => this.updateComplete, covered: () => Boolean(this.#star.speaking || this.over || this.choosing || this.unfolding || this.#marking || this.desk.view.working(this.#card)) });
    this.#star = new CardStar({ desk: () => this.desk, card: () => this.desk.view.card(this.desk.opened), root: () => this.renderRoot as ShadowRoot, earlier: () => this.#earlier!, choose: id => { const take = this.#takes.find(take => take.id === id); if (take) this.#choose(take); }, free: () => !this.choosing && !this.unfolding && !this.#marking, repaint: () => { this.over = null; this.requestUpdate(); } }); }
  disconnectedCallback() { super.disconnectedCallback(); this.#size.disconnect(); this.#threads?.stop(); this.#lights?.stop(); this.#threads = this.#lights = undefined; this.#earlier?.stop(); this.#star.stop(); this.#clock?.stop(); removeEventListener('pointerdown', this.#outside, true); }
  #wrote = (event: Event) => { const field = event.composedPath()[0]; if (field instanceof Element && field.matches('textarea.words')) starFriend.wrote(this.#star); };
  /** What to put in was being chosen as the press began: that goes first, alone. */
  #chose = false;
  /** Where along a film the + that opened the chooser stands. */
  #addAt = 0;
  #outside = (event: Event) => { const held = this.#earlier!.held && !event.composedPath().some(row => row instanceof Element && row.matches('.earlier, .end, .how-made')); if (held) this.#earlier!.back(); this.#chose = this.choosing || held; if (this.choosing && !event.composedPath().some(row => row instanceof Element && row.matches('.add'))) this.choosing = false; };

  willUpdate() {
    const { desk } = this, card = this.#card, kind = kindOf(card), making = desk.view.working(card), active = desk.board!.state?.active;
    if (this.#id !== card.id) {
      this.over = null; this.choosing = this.peeking = this.unfolding = this.planning = this.scripting = false; this.nearer = ''; this.tab = 'new'; this.#painting.stop(); this.#framing.stop(); this.#making = making; this.#clock?.stop();
      this.#clock = kind === 'join' ? new JoinClock(desk, () => desk.view.card(card.id), id => this.renderRoot.querySelector<HTMLVideoElement>(`video[data-cut="${id}"]`), () => { this.requestUpdate(); this.renderRoot.querySelector('awiw-canvas-join-line')?.requestUpdate(); }) : undefined;
      if (this.#clock) { const clock = this.#clock, words = new FilmWords(); clock.follow = () => { const { settings = {} } = desk.view.card(card.id) || {}; words.draw(this.renderRoot, clock.film || clock.whole || this.over ? null : clock.words, clock.lines, clock.trying ? { ...settings, captionLook: clock.trying } : settings, clock.t, clock.seconds, clock.on); this.renderRoot.querySelector('awiw-canvas-script')?.mark(); }; }
      this.catalog = null; if (kind === 'image' || kind === 'video') void desk.boards.catalog(kind).then(found => { if (this.#id === card.id) this.catalog = found; }).catch(() => {});
    }
    if (making && !this.#making) this.#before = desk.board!.shown?.[card.id];
    // (Stopped: it shows what it held, and nothing is drawn out.)
    if (this.#making && !making && desk.view.made(card) && this.#before !== desk.board!.shown?.[card.id]) { this.#clock?.roll(false); if (!motionReduced() && !isSound(card) && kind !== 'person' && !shownTake(desk.board!, card.id)?.larger) { this.unfolding = true; setTimeout(() => { this.unfolding = false; }, 8000); } }
    if (this.#making && !making && this.#before !== desk.board!.shown?.[card.id]) queueMicrotask(() => this.#star.made());
    this.#making = making; this.#earlier!.before();
    if (making) { this.#since = active?.nodeId === card.id ? active.startedAt : ''; this.#painting.stop(); this.#framing.stop(); }
    if (this.over && !desk.board!.takes?.[card.id]?.includes(this.over)) this.over = null;
  }
  protected updated() {
    this.dataset.speaking = String(this.#star.speaking);
    if (!this.width) return;
    const card = this.#card, fresh = this.#id !== card.id;
    this.#id = card.id; this.media = this.renderRoot.querySelector<HTMLMediaElement>('.media'); if (this.#clock) this.#clock.film = this.over ? null : this.media as HTMLVideoElement | null;
    this.#findTake(); this.#drawThreads(); this.#painting.follow(this.renderRoot.querySelector('canvas.brush'));
    if (!fresh) return;
    this.#flyIn();
    void Promise.resolve().then(() => { const words = hasTakes(this) ? null : this.#words; if (words) words.focusWords(); if (!deepFocus()?.matches('textarea')) this.focus({ preventScroll: true }); });
  }
  /** Where this card's words are written. */
  get #words() { return this.renderRoot.querySelector<Words>('awiw-canvas-sheet, awiw-canvas-person-side') || this.renderRoot.querySelector<Words>('awiw-open-side'); }
  /** Everything comes from where it stands on the board. */
  #flyIn() {
    if (motionReduced()) return;
    const { surface, view } = this.desk;
    for (const element of this.renderRoot.querySelectorAll<HTMLElement>('[data-fly]')) {
      const card = view.card(element.dataset.fly!); if (!card) continue;
      const box = surface.boxOf(card), [x, y] = surface.toScreen(box.x, box.y), w = box.w * surface.view.k, h = w * this.desk.shape(card), to = { left: element.style.left, top: element.style.top, width: element.style.width, height: element.style.height };
      element.animate([{ left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px' }, to], { duration: 500, easing: EASE });
    }
    for (const part of this.renderRoot.querySelectorAll('.side, .under')) part.animate([{ opacity: 0, transform: part.matches('.side') ? 'translateX(18px)' : 'translateY(14px)' }, { opacity: 1, transform: 'none' }], { duration: 420, easing: EASE });
  }

  // --- where everything stands ---------------------------------------------
  /** How tall the frame is for its width. */
  #ratio() {
    const { desk } = this, card = this.#card, kind = kindOf(card); if (kind === 'person') return !this.over && twoOf(desk, card, this.tab) || this.over?.build && this.over.bodies?.[this.over.build] ? .75 : 1.5;
    const size = isSound(card) ? plannedSize(desk, card) : this.over?.size || (desk.media(card) && !(kind === 'join' && this.#seesCuts) ? shownTake(desk.board!, card.id)?.size || desk.media(card)?.size || card.size : null) || plannedSize(desk, card); return size ? size[1] / size[0] : kind === 'image' ? 1 : 9 / 16;
  }
  /** What stands under the frame, in parts of the screen: a line of time, or a film's cuts. */
  /** The captions stand below the cuts: not while the film made of them is looked at, which holds them, unless they are known anyway. */
  get #written() { const clock = this.#clock!; return clock.captioned && (this.#seesCuts || Boolean(clock.words)); }
  #under() { const card = this.#card, kind = kindOf(card); return kind === 'video' ? 7.4 : kind === 'join' ? joinTall(this.#clock!.sounds.length, this.#written) + 1.4 : isSound(card) ? kind === 'voice' && !this.desk.media(card) ? 3.4 : 8.6 : 0; }
  /** The room the card has. While the star is asked everything of it is a little smaller and stands to the left. */
  get #room() { const { width, height } = this; return this.#star.aside ? { width: width * .6 / ASIDE, height: height / ASIDE } : { width, height }; }
  #layout() {
    const { width: W, height: H } = this.#room, card = this.#card, join = kindOf(card) === 'join', u = unitOf(this.width, this.height), edge = SIDE * u / (this.#star.aside ? ASIDE : 1), takes = !join && this.#takes.length > 0, r = this.#ratio(), under = this.#under() * u;
    const rows = join ? [] : materials(this.desk.board!, card), floats = this.#earlier!.rows, held = rows.length + this.#earlier!.places, least = rows.length ? 24 * u : floats.length ? 22.5 * u : join && this.#takes.length ? 18 * u : 12 * u;
    // (On a narrow screen the frame gives way to what stands on its left, so that what is made from it still has its place.)
    const room = H - (takes ? 15.5 : 7) * u - under, sideW = Math.min(31 * u, W * .32), gap = 3.6 * u, w = Math.min(44 * u, room / r, Math.max(22 * u, W - least - gap - sideW - 12 * u)), h = w * r, all = w + gap + sideW;
    const x = Math.max(least, Math.min((W - all) / 2 + 2 * u, W - all - 12 * u)), y = Math.max(4 * u, (H - (takes ? 9 * u : 0) - under - h) / 2), big: Box = { x, y, w, h };
    const each = Math.min(13 * u, (H - 12 * u) / Math.max(1, held) - 1.6 * u), total = held * (each + 1.6 * u) - 1.6 * u, top = (H - total) / 2 - (takes ? 3 * u : 0);
    const mats = rows.map((row, at) => { const part = row.wire.view?.box, shape = this.desk.shape(row.card) * (part ? part[3] / part[2] : 1), mw = Math.min(each / shape, 11 * u), mh = mw * shape; return { row, box: { x: Math.max(edge, x - 11.5 * u - mw), y: top + at * (each + 1.6 * u) + (each - mh) / 2, w: mw, h: mh }, into: y + h * (at + .5) / rows.length }; });
    // (An earlier picture is a little smaller than what is really wired in, and stands at the edge.)
    const pics = floats.map(({ ratio }, at): Box => { const small = each * .84, pw = Math.min(small * ratio, 11 * u), ph = pw / ratio; return { x: SIDE * u, y: top + (rows.length + at) * (each + 1.6 * u) + (each - ph) / 2, w: pw, h: ph }; });
    // (A line of time under a narrow frame still has room to be read along.)
    const wide = Math.min(Math.max(w, 30 * u), join ? all : w + gap - u), line = { x: join ? x : x + Math.min(0, (w - wide) / 2), y: y + h + 1.3 * u, w: join ? all : wide };
    return { u, big, mats, pics, foot: top + total + .8 * u, left: SIDE * u, width: W, height: H, taken: takes, line, under, side: { x: x + w + gap, w: sideW }, matsEnd: rows.length + floats.length ? top + total + (floats.length ? 3 : .8) * u : H / 2 - u };
  }
  /** What it made, without the faces still to choose from. */
  get #takes(): Take[] { return (this.desk.board!.takes?.[this.#card.id] || []).filter(take => !take.fresh); }
  /** A film is seen as its cuts lie now: nothing is made yet, or something is otherwise than in the one made. */
  get #seesCuts() { const take = shownTake(this.desk.board!, this.#card.id); return !this.over && (this.#framing.on || this.scripting || !take || !this.desk.media(this.#card) || this.#changed(take)); }
  #changed(take: Take) { const { desk } = this, card = this.#card; return joinLook(desk.board!, card) !== takeLook(take) || outOfDate(desk, card); }
  #drawThreads() {
    const [under, over] = this.renderRoot.querySelectorAll<HTMLCanvasElement>('.threads'), { desk } = this, own = () => this.#room, card = this.#card, ground = this.#layout(), { big, mats } = ground, here = desk.board!;
    const rows: Thread[] = mats.map(({ row, box, into }) => {
      const a: [number, number] = [box.x + box.w, box.y + box.h / 2], d: [number, number] = [big.x, into], pull = Math.max(40, (d[0] - a[0]) / 2);
      return { id: row.wire.id, from: row.card.id, to: card.id, run: [a, [a[0] + pull, a[1]], [d[0] - pull, d[1]], d] as Bend, down: false, faint: false, hot: true, picked: false, colours: desk.strands.of(desk, row.card), start: a, end: d, startWide: box.h, endWide: big.h / mats.length, among: mats.length };
    });
    const room = () => ({ get board() { return desk.board; }, get view() { return desk.view; }, picked: new Set<string>(), surface: { get width() { return own().width; }, get height() { return own().height; }, view: { x: 0, y: 0, k: 1 }, toCanvas: (at: [number, number]) => at } });
    this.#threads ||= new Threads(room(), under, over);
    // (The threads of earlier pictures run over the frame; they are put away with the pictures.)
    const lights = this.renderRoot.querySelector<HTMLCanvasElement>('.lights');
    if (!lights) { this.#lights?.stop(); this.#lights = undefined; } else (this.#lights ||= new Threads(room(), lights, document.createElement('canvas'))).show(this.#earlier!.threads(ground), null);
    if (here) this.#threads.show(rows, null);
  }

  // --- the hands -----------------------------------------------------------
  shut = () => { const { desk } = this, card = this.#card, { prompt, lyrics } = card.settings || {}; if (!hasTakes(this) && !desk.media(card) && !prompt?.trim() && !lyrics?.trim() && !materials(desk.board!, card).length && !desk.view.working(card)) { desk.picked = new Set([card.id]); desk.opened = ''; desk.remove(); } else desk.open(''); };
  key(event: KeyboardEvent) {
    const at = event.composedPath()[0], field = at instanceof Element && at.matches('textarea, input'), { desk } = this;
    if (event.key === 'Escape') { event.preventDefault(); if (this.#painting.on) this.#painting.stop(); else if (this.#framing.on) this.#framing.stop(); else if (this.scripting) this.#script(false); else if (this.choosing) this.choosing = false; else if (!this.#earlier!.back()) { deepFocus()?.blur(); this.shut(); } }
    else if (event.key === ' ' && !field && !(at instanceof Element && at.matches('button'))) { event.preventDefault(); if (!event.repeat) this.#hold(); }
    else if (!field && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') { event.preventDefault(); desk.undo(); }
    else if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); if (!stopping(desk, this.#card)) this.#make(); }
  }
  #peek(on: boolean) { this.peeking = on; emit(this, 'peek', on); }
  #hold = () => { this.#peek(true); for (const name of ['pointerup', 'pointercancel', 'keyup']) addEventListener(name, () => this.peeking && this.#peek(false), { once: true }); };
  /** The captions are opened beside the film, at the line that is there at this moment, or put away. */
  #script = (on: boolean, at?: number) => {
    const clock = this.#clock!, card = this.#card; this.over = null; this.scripting = on; clock.trying = ''; if (on && !clock.captioned) { this.desk.boards.checkpoint(); this.desk.setValues(card, { captions: 'bottom' }); }
    void this.updateComplete.then(() => { clock.told(); if (at !== undefined) this.renderRoot.querySelector('awiw-canvas-script')?.focusAt(at); });
  };
  /** What was made larger is looked at closely; held, as it was before. */
  #near = (event: CustomEvent<'' | 'near' | 'was'>) => { this.nearer = event.detail; if (event.detail) { this.media?.pause(); this.#clock?.roll(false); } };
  #make(extra: Record<string, unknown> = {}) { this.over = null; this.scripting = false; this.nearer = ''; this.planning = false; this.media?.pause(); this.#clock?.roll(false); this.desk.go(this.desk.makeByHand(this.#card, extra)); }
  /** A result is put back; its words and values too, unless something was written since the one before it. A film's cuts lie again as it was joined. */
  #choose(take: Take) {
    const { desk } = this, card = this.#card, board = desk.board!, now = shownTake(board, card.id), cares = (row: Pick<Card, 'care' | 'ownCare'>) => JSON.stringify([row.care || [], row.ownCare || []]), plain = (settings: object = {}) => JSON.stringify(Object.entries(settings).filter(([key, value]) => key !== 'seed' && key !== 'generation' && value !== undefined).sort()); this.over = null; this.planning = false;
    if (take.wires) {
      const there = take.wires.filter(wire => desk.view.card(wire.from)); this.#clock!.roll(false);
      desk.edit(() => { board.wires = [...board.wires.filter(wire => wire.to !== card.id), ...there.map(wire => ({ ...structuredClone(wire), id: crypto.randomUUID(), to: card.id }))]; Object.assign(card, valuesOf(take)); });
    } else if (now && now !== take && plain(now.settings) === plain(card.settings) && cares(now) === cares(card)) desk.set(card, valuesOf(take));
    desk.go(desk.boards.take(card.id, take.id));
  }
  /** The takes run sideways: the wheel moves along them. */
  #slide = (event: WheelEvent) => { const strip = event.currentTarget as HTMLElement; if (strip.scrollWidth <= strip.clientWidth || !event.deltaY) return; event.preventDefault(); strip.scrollLeft += event.deltaY; };
  /** The take the card shows is in sight among many. */
  #findTake() { const strip = this.renderRoot.querySelector<HTMLElement>('.takes:not(.films)'), at = strip?.querySelector<HTMLElement>('.take.at'), now = this.desk.board!.shown?.[this.#card.id] || ''; if (!strip || !at || this.#found === now) return; this.#found = now; strip.scrollLeft = at.offsetLeft + at.offsetWidth / 2 - strip.clientWidth / 2; }
  #little = () => { changeALittle(this.desk, this.#card); void this.updateComplete.then(() => this.#words?.focusWords()); };
  async #mend(field: HTMLInputElement) {
    const text = field.value.trim(), { desk } = this, card = this.#card, size = shownTake(desk.board!, card.id)?.size || desk.media(card)?.size;
    if (!this.#painting.any || !size) return desk.toast(say('mendEmpty'), { kind: 'error' });
    if (!text) return field.focus();
    const { fileId } = await desk.boards.addFile(await this.#painting.file(size));
    this.#painting.stop(); await desk.makeByHand(card, { mend: { text, fileId } });
  }
  /** The video stands at the moment it ends, and a frame lies over it: what the next one begins on. */
  #frame = async (free: boolean) => { const line = this.renderRoot.querySelector('awiw-canvas-time-line')!, id = this.#card.id; await line.counted; if (this.#card?.id !== id || !line.isConnected) return; this.over = null; line.toFrame(free ? line.frame : line.last); this.#framing.start(line.media instanceof HTMLVideoElement && line.media.videoWidth / line.media.videoHeight || 1, free); void this.updateComplete.then(() => this.renderRoot.querySelector<HTMLElement>('.framing')?.focus()); };
  #goOn = () => {
    const { desk } = this, line = this.renderRoot.querySelector('awiw-canvas-time-line')!, { frame, last } = line, { box, shape, free } = this.#framing, view = { ...(frame === last ? {} : { at: frame }), ...(box ? { box } : {}) }; this.#framing.stop();
    desk.go(Promise.resolve(!free ? desk.goOn(this.#card, view, shape) : box ? desk.takePart(this.#card, view, shape) : line.takeOut()));
  };
  /** Of a cut of the film only a part is to be seen: a frame lies over all of it, in its own shape. */
  #part = async (id: string) => {
    const clock = this.#clock!, cut = clock.cuts.find(row => row.card.id === id); if (!cut) return; clock.roll(false); this.over = null; clock.sel = clock.whole = id;
    if (clock.cutAt(clock.t)?.card.id !== id) clock.seek(cut.at); this.#framing.start(1, false, cut.wire.view?.box); clock.told(); await this.updateComplete;
    const video = this.renderRoot.querySelector<HTMLVideoElement>(`video[data-cut="${id}"]`); if (video && !video.videoWidth) await new Promise(done => { video.addEventListener('loadedmetadata', done, { once: true }); video.addEventListener('error', done, { once: true }); });
    if (video && this.#framing.on && clock.whole === id) { this.#framing.start(1, false, cut.wire.view?.box, pictureIn(video)); await this.updateComplete; this.renderRoot.querySelector<HTMLElement>('.framing')?.focus(); }
  };
  #partDone = () => { const clock = this.#clock!, { box } = this.#framing, id = clock.whole; this.#framing.stop(); this.desk.edit(() => { const wire = this.desk.board!.wires.find(row => row.to === this.#card.id && row.from === id); if (!wire) return; if (box) wire.view = { box }; else delete wire.view; }); };
  #seen = (event: Event) => {
    if (this.unfolding) void this.renderRoot.querySelector<CanvasWeave>('.big awiw-canvas-weave')?.unfold(event.target as HTMLImageElement | HTMLVideoElement).then(() => { this.unfolding = false; if (this.media instanceof HTMLVideoElement) this.#play(); });
  };
  #play = () => { const line = this.renderRoot.querySelector('awiw-canvas-time-line'), { media } = this; if (line) line.play(); else if (media?.paused) void media.play().catch(() => {}); else media?.pause(); };
  /** One of the faces is chosen: the rest need not be made any more. */
  #face = (event: CustomEvent<Take>) => { const { desk } = this, card = this.#card, take = event.detail; desk.go((async () => { if (desk.view.working(card)) await desk.boards.stopMaking(card.id); await desk.boards.take(card.id, take.id); })()); };
  #character = (event: CustomEvent<Person>) => { const { id, name, pictures } = event.detail; this.desk.edit(() => Object.assign(this.#card, { characterId: id, title: name, pictures })); };
  #tabbed = (event: CustomEvent<Tab>) => { this.tab = event.detail; if (this.tab === 'mine' && !this.people) this.desk.go(this.desk.boards.people().then(rows => { this.people = rows; })); };

  // --- what is seen --------------------------------------------------------
  /** A card as a small picture: a sound as it is heard, a person with their body. */
  #small(card: Card, wire?: Wire) {
    const shown = this.desk.media(card); if (!shown) return '';
    // (Of a video that is gone on from, or made into a picture, the moment that goes in is seen.)
    if (wire && shown.kind === 'video' && (wire.role === 'from' || this.#card.kind === 'image')) return html`<img src=${momentUrl(this.desk.board!.id, card.id, [shown.key, useOf(this.desk.board!, card)?.[1] || ''].join(':'), wire.view)} alt="" draggable="false">`;
    if (isSound(card)) return html`<awiw-canvas-wave .shown=${shown} .count=${48}></awiw-canvas-wave>`;
    return html`<img src=${shown.thumb || shown.url} alt="" draggable="false">`;
  }
  #mat({ row, box, into }: { row: Material; box: Box; into: number }, big: Box) {
    const { desk } = this, { card, wire, role } = row, name = nameOf(desk, card), roles = rolesOf(card, this.#card), between = big.x - box.x - box.w, x = box.x + box.w + between / 2, y = box.y + box.h / 2 + (into - box.y - box.h / 2) * .55, tint = desk.strands.of(desk, card).lit, body = kindOf(card) === 'person' ? picturesOf(desk, card).body : '';
    const turn = () => desk.setRole(wire, roles[(roles.indexOf(role) + 1) % roles.length]);
    return html`<div class="mat" data-fly=${card.id} style="${put(box)};--tint:${tint}"><button type="button" class="picture ${isSound(card) ? 'heard' : ''}" title=${say('openIt', { name })} aria-label=${say('openIt', { name })} @click=${() => desk.open(card.id)}>${this.#small(card, wire)}</button>${body ? html`<img class="also" src=${body} alt="">` : ''}
        <button type="button" class="round" aria-label=${say('drop', { name })} title=${say('drop', { name })} @click=${() => desk.unwire(wire.from, wire.to)}>×</button></div>
      <button type="button" class="role" style="left:${x}px;top:${y}px;max-width:calc(${between}px - var(--u) * .6);--tint:${tint}" title=${say('roleHint')} ?disabled=${roles.length < 2} @click=${turn}>${say('role.' + role)}</button>`;
  }
  #addTo(at: { x: number; y: number }) {
    const { desk } = this, card = this.#card, join = kindOf(card) === 'join', made = this.choosing ? desk.standing.filter(row => desk.media(row) && desk.view.canWire(row.id, card.id)) : [], can = join ? made : made.reverse(), from = { id: card.id, side: 'in' as const }, kinds = (Object.keys(DIRECT_KINDS) as DirectKind[]).filter(kind => kind !== 'join' && rolesOf(DIRECT_KINDS[kind] as Card, card).length);
    const bring = (act: () => void) => { this.choosing = false; act(); }, films = join ? can.filter(row => kindOf(row) === 'video').sort((a, b) => a.y - b.y || a.x - b.x) : [], beside = () => desk.beside(card, 'in', kinds[0] === 'video' ? 'video' : 'image');
    return html`<div class="add" style="left:${at.x}px;top:${at.y}px">${join ? '' : html`<button type="button" class="quiet" aria-expanded=${this.choosing} @click=${() => { this.choosing = !this.choosing; }}>${say('material')}</button>`}
      ${this.choosing ? html`<div class="chooser">${films.length > 1 ? html`<button type="button" title=${say('joinAllHint')} @click=${() => bring(() => desk.wireUp(films.map(row => row.id), card.id))}>${say('joinAll', { n: films.length })}</button>` : ''}${can.length ? html`<div class="there">${can.map(row => html`<button type="button" style="--tint:${desk.strands.of(desk, row).lit}" title=${nameOf(desk, row)} aria-label=${nameOf(desk, row)} @click=${() => { this.choosing = join && can.length > 1; desk.wireUp([row.id], card.id); }}>${this.#small(row)}</button>`)}</div>` : ''}
        <button type="button" @click=${() => bring(() => { desk.picking = { what: 'library', from, at: null }; desk.paint(); })}>${say('fromLibrary')}</button><button type="button" @click=${() => bring(() => desk.chooseFiles(beside(), from))}>${say('fromFile')}</button>
        ${kinds.map(kind => html`<button type="button" @click=${() => bring(() => desk.addDirect(kind, { card, side: 'in' }))}>${say('newIn', { name: say('kind.' + kind) })}</button>`)}</div>` : ''}</div>`;
  }
  #acts() {
    const { desk } = this, card = this.#card;
    if (this.#painting.on) return '';
    if (this.#framing.on && kindOf(card) === 'join') return html`<div class="acts on"><p class="tells"><span>${say(this.#framing.box ? 'partCloser' : 'partHow')}</span></p><button type="button" @click=${this.#partDone}>${say(this.#framing.box ? 'partGo' : 'partAll')}</button><button type="button" @click=${() => this.#framing.stop()}>${say('mendStop')}</button></div>`;
    if (this.#framing.on) return html`<div class="acts on"><p class="tells"><span>${say((this.#framing.free ? 'cut' : 'frame') + (this.#framing.box ? 'Closer' : 'How'))}</span></p><button type="button" @click=${this.#goOn}>${say(this.#framing.free ? 'frameOut' : 'frameGo')}</button><button type="button" @click=${() => this.#framing.stop()}>${say('mendStop')}</button></div>`;
    if (kindOf(card) === 'video') return html`<div class="acts">${shownTake(desk.board!, card.id) ? html`<button type="button" @click=${this.#little}>${say('do.again')}</button>` : ''}<button type="button" title=${say('do.fromHint')} @click=${() => this.#frame(false)}>${say('do.from')}</button></div>`;
    if (kindOf(card) !== 'image') return '';
    return html`<div class="acts"><button type="button" @click=${this.#little}>${say('do.again')}</button><button type="button" @click=${() => this.#painting.start()}>${say('do.mend')}</button></div>`;
  }
  /** What a large one was before, over it: the smaller take, or of a film the cut that is there at this moment. */
  #smaller(card: Card) {
    const { desk } = this, board = desk.board!, take = shownTake(board, card.id); if (!this.nearer || !take?.larger) return '';
    const clock = this.#clock, cut = clock?.cutAt(clock.t), small = cut ? undefined : smallerOf(board, card.id, take), shown = cut ? cut.shown : small && takeShown(board, small); if (!shown) return ''; const see = this.nearer === 'was' ? 'see' : '';
    if (shown.kind === 'image') return html`<img class="before ${see}" src=${shown.url} alt="">`; const at = cut ? (cut.a + (clock!.t - cut.at) * cut.fps + .5) / cut.fps : this.media?.currentTime || 0;
    return html`<video class="before ${see}" src=${shown.url} preload="auto" muted playsinline @loadedmetadata=${(event: Event) => { const video = event.target as HTMLVideoElement; video.currentTime = at; showPart(video, cut?.wire.view?.box); }}></video>`;
  }
  /** What the big frame holds, by what the card is. */
  #inside(card: Card, kind: string) {
    const { desk, over: take } = this, shown = take ? takeShown(desk.board!, take) : desk.media(card), busy = desk.view.working(card);
    if (kind === 'person') return html`<awiw-canvas-person-view .desk=${desk} .card=${card} .take=${take} .tab=${this.tab} .people=${this.people} @face=${this.#face} @character=${this.#character}></awiw-canvas-person-view>`;
    if (isSound(card)) return html`${shown ? keyed(shown.key, html`<audio class="media" src=${shown.url} preload="auto"></audio>`) : ''}${busy && !take ? this.#since ? '' : html`<p class="ask waits">${card.settings?.prompt || ''}</p>` : html`<awiw-canvas-sheet .desk=${desk} .card=${card} .take=${take} .media=${this.media}></awiw-canvas-sheet>`}`;
    if (kind === 'join' && this.#seesCuts) { const cuts = this.#clock!.cuts.filter(cut => cut.shown); return cuts.length ? html`${repeat(cuts, cut => cut.shown!.key + cut.card.id, cut => html`<video class="cut" data-cut=${cut.card.id} src=${cut.shown!.url} preload="auto" playsinline @loadeddata=${() => this.#clock!.show()} @click=${() => this.#clock!.roll()}></video>`)}<p class="told" title=${say('captionCarry')} hidden @pointerdown=${(event: PointerEvent) => { const clock = this.#clock!; clock.roll(false); carryWords(event, desk, card, clock.words!, () => this.#script(true, clock.t)); }}></p><p class="titled" hidden></p>` : busy ? '' : html`<i class="glow"></i><p class="ask">${say('ask.join')}</p>`; }
    if (shown?.kind === 'video') return keyed(shown.key, html`<video class="media" src=${shown.url} poster=${shown.thumb || ''} preload="auto" playsinline ?loop=${kind === 'join'} .muted=${Boolean(take)} ?autoplay=${Boolean(take)} @loadeddata=${this.#seen} @click=${this.#play}></video>`);
    if (shown) return html`<img src=${shown.url} alt=${nameOf(desk, card)} draggable="false" @load=${this.#seen}>`;
    return busy ? '' : html`<i class="glow"></i>${card.settings?.prompt ? '' : html`<p class="ask">${say('ask.' + kind)}</p>`}`;
  }
  /** How large it was made, in its corner. */
  #mark(take?: Take) { return take?.larger && this.nearer !== 'was' ? html`<b class="mark">${largerName(take.larger)}</b>` : ''; }
  #big(box: Box) {
    const { desk } = this, card = this.#card, kind = kindOf(card), busy = desk.view.working(card), take = this.over, own = desk.view.result(card), being = kind === 'person' && Boolean(shaping(desk, card)), larger = busy && own?.enlarge, weaving = !take && !larger && (busy || this.unfolding), faces = kind === 'person' && facesOf(desk, card).length;
    const weave = weaving ? html`<awiw-canvas-weave class=${being ? 'half' : ''} ?apart=${!faces} .desk=${desk} .card=${card} .since=${this.#since || (this.unfolding ? new Date().toISOString() : '')} .usual=${desk.view.usualSeconds(card)} .words=${weavesWords(desk, card)}></awiw-canvas-weave>` : '';
    return html`<div class="big ${this.unfolding && !take ? 'unfolding' : ''} ${this.nearer ? 'near' : ''}" data-fly=${card.id} style=${put(box)}>${kind === 'person' ? html`${weave}${this.#inside(card, kind)}` : html`${this.#inside(card, kind)}${weave}`}
      ${this.#smaller(card)}${this.#mark(take || (kind === 'join' && this.#seesCuts ? undefined : shownTake(desk.board!, card.id)))}
      ${this.#earlier!.ghost()}
      ${busy && !take && !larger ? html`<div class="clock">${this.#since ? html`<awiw-canvas-since .from=${this.#since}></awiw-canvas-since>` : html`<small>${say('waits')}</small>`}${own?.doing ? html`<small>${say('doing.' + own.doing)}</small>` : ''}${own?.of ? html`<small>${say('doing', { n: (own as { at?: unknown }).at as number + 1, of: own.of })}</small>` : ''}</div>` : ''}
      ${this.#framing.on ? this.#framing.view(say(kind === 'join' ? 'partHow' : this.#framing.free ? 'cutHow' : 'frameHow')) : ''}
      ${this.#painting.on ? html`<canvas class="brush" @pointerdown=${this.#painting.stroke} @pointermove=${this.#painting.stroke} @pointerup=${this.#painting.stroke} @pointercancel=${this.#painting.stroke} @wheel=${this.#painting.wheel}></canvas><i class="ring" style="${box.w > box.h ? 'width' : 'height'}:${this.#painting.wide * 100}%"></i>` : ''}
      ${(shownTake(desk.board!, card.id) || this.#framing.on || kind === 'video' && desk.media(card)) && !busy && !take && !this.unfolding ? this.#acts() : ''}</div>`;
  }
  /** What stands under the frame. */
  #line({ x, y, w }: { x: number; y: number; w: number }) {
    const { desk } = this, card = this.#card, kind = kindOf(card), at = `left:${x}px;top:${y}px;width:${w}px`;
    if (kind === 'join') return html`<awiw-canvas-join-line class="under" style=${at} .desk=${desk} .card=${card} .clock=${this.#clock} .scripting=${this.scripting} .written=${this.#written} @caption=${(event: CustomEvent<number>) => this.#script(true, event.detail)} @part=${(event: CustomEvent<string>) => { void this.#part(event.detail); }} @add=${(event: CustomEvent<number>) => { this.#addAt = event.detail; this.choosing = true; }}></awiw-canvas-join-line>`;
    if (kind !== 'video' && !isSound(card)) return '';
    const recipe = kind === 'video' ? this.catalog?.recipes?.find(row => row.id === makerOf(desk, card)) : undefined, limits = recipe?.limits?.frames ? { frames: recipe.limits.frames, fps: recipe.defaults?.fps || 24 } : null;
    return html`<awiw-canvas-time-line class="under ${w < 36 * unitOf(this.width, this.height) ? 'narrow' : ''}" style=${at} .desk=${desk} .card=${card} .take=${this.over} .media=${this.media} .limits=${limits} .planning=${this.planning} @planned=${() => { this.planning = false; }} @sing=${(event: CustomEvent<object>) => this.#make({ sing: event.detail })} @little=${this.#little} @out=${() => this.#frame(true)}></awiw-canvas-time-line>`;
  }
  #side() {
    const { desk } = this, card = this.#card, kind = kindOf(card), make = (event: CustomEvent<Record<string, unknown>>) => this.#make(event.detail), model = () => chooseModelFor(desk, card, this.renderRoot.querySelector<HTMLElement>('.big')!), take = shownTake(desk.board!, card.id);
    if (kind === 'person') return html`<awiw-canvas-person-side .desk=${desk} .card=${card} .tab=${this.tab} @make=${make} @model=${model} @tab=${this.#tabbed} @grow=${() => desk.go(desk.growPerson(card))}></awiw-canvas-person-side>`;
    if (this.scripting) return html`<awiw-canvas-script .desk=${desk} .card=${card} .clock=${this.#clock} @done=${() => this.#script(false)}></awiw-canvas-script>`;
    const changed = Boolean(take && kind === 'join' && this.#changed(take)), look = !take ? '' : !changed ? 'same' : !take.larger ? 'new' : sameBare(desk.board!, card, take) && !outOfDate(desk, card) ? 'words' : 'small';
    return html`<awiw-open-side .desk=${desk} .card=${card} .over=${this.over} .catalog=${this.catalog} .planning=${this.planning} .look=${look} @script=${() => this.#script(true)} @make=${make} @model=${model} @written=${() => this.#earlier!.written()} @plan=${(event: CustomEvent<boolean>) => { this.planning = event.detail; }}></awiw-open-side>`;
  }
  #strip(box: Box, u: number, under: number) {
    const { desk } = this, card = this.#card, takes = this.#takes, now = desk.board!.shown?.[card.id], join = kindOf(card) === 'join', sound = isSound(card);
    if (!takes.length || kindOf(card) === 'person' && personShows(desk, card, this.tab) === 'faces') return '';
    const at = join ? `left:${SIDE * u}px;width:${10 * u}px;top:${5 * u}px;height:${Math.max(6 * u, box.y + box.h - 5 * u)}px` : `left:${box.x - 3 * u}px;width:${box.w + 6 * u}px;top:${box.y + box.h + under + 1.2 * u}px`;
    // The words for a painted part stand below the picture, so that every spot of it can be painted.
    if (this.#painting.on) { const { editEngine } = card.settings || {}, editor = modelIn(desk, card, editorOf({ editEngine })?.paint ? { editEngine } : {}, true).name; return html`<div class="acts on below" style=${at}><p class="tells">${say('mendKeeps')}</p><input class="fix" placeholder=${say('mendWords')} aria-label=${say('mendWords')} @keydown=${(event: KeyboardEvent) => { if (event.key === 'Enter') desk.go(this.#mend(event.target as HTMLInputElement)); }}><button type="button" title=${say('mendWith', { name: editor })} @click=${() => desk.go(this.#mend(this.renderRoot.querySelector<HTMLInputElement>('.fix')!))}>${say('mendGo')}</button><button type="button" aria-pressed=${this.#painting.erases} @click=${() => this.#painting.swap()}>${say('mendErase')}</button><button type="button" @click=${() => this.#painting.stop()}>${say('mendStop')}</button></div>`; }
    return html`<div class="takes ${join ? 'films' : ''}" style=${at} @pointerleave=${() => { this.over = null; }} @wheel=${join ? null : this.#slide}>${repeat(takes, take => take.id, (take, at) => { const shown = takeShown(desk.board!, take); return html`<span class="take ${sound ? 'sound' : ''} ${take.id === now ? 'at' : ''}" style="--tone:var(--canvas-${kindOf(card)})"><button type="button" aria-label=${say('take', { n: at + 1 })} aria-pressed=${take.id === now} style=${sound || join ? '' : `aspect-ratio:${take.size ? take.size.join('/') : '1'}`}
          @pointerenter=${() => { this.over = take.id === now ? null : take; }} @click=${() => this.#choose(take)}>${sound ? html`<awiw-canvas-wave .shown=${shown} .count=${36}></awiw-canvas-wave>` : html`<img src=${shown.thumb!} alt="" loading="lazy">`}${take.larger ? html`<em>${largerName(take.larger)}</em>` : take.did ? html`<em>${say('did.' + take.did)}</em>` : join && take.size ? html`<em>${take.size.join('×')}</em>` : ''}</button>${takes.length > 1 ? html`<button type="button" class="round" aria-label=${say('drops', { n: at + 1 })} title=${say('drops', { n: at + 1 })} @click=${() => { this.over = null; desk.go(desk.boards.take(card.id, take.id, true)); }}>×</button>` : ''}</span>`; })}
      ${takes.length > 1 && !join ? html`<button type="button" class="quiet out" @click=${() => desk.go(desk.takeOut(card, shownTake(desk.board!, card.id)!).then(() => desk.toast(say('outSaid'))))}>${say('out')}</button>` : ''}</div>`;
  }
  #uses(x: number, y: number) {
    const { desk } = this, card = this.#card, rows = desk.view.outputs(card), person = kindOf(card) === 'person', next = !desk.media(card) ? [] : (Object.keys(DIRECT_KINDS) as DirectKind[]).filter(kind => rolesOf(card, DIRECT_KINDS[kind] as Card).length && (!person || kind === 'voice' && hasVoice(desk, card)));
    return html`<nav class="uses" style="left:${x}px;top:${y}px" aria-label=${say('uses')}>${rows.map(row => { const busy = desk.view.working(row), old = !busy && outOfDate(desk, row); return html`<button type="button" class=${old ? 'old' : ''} @click=${() => desk.open(row.id)}><span class=${isSound(row) ? 'heard' : ''} style="aspect-ratio:${(1 / desk.shape(row)).toFixed(4)};--tint:${desk.strands.of(desk, row).lit}">${this.#small(row)}</span><b class="cut">${nameOf(desk, row)}</b><small>${busy ? say('making') : old ? say('stale') : ''}</small></button>`; })}
      ${next.length ? html`<div class="next"><small>${say('next')}</small>${next.map(kind => html`<button type="button" class="quiet" @click=${() => desk.addDirect(kind, { card, side: 'out' })}>+ ${say('kind.' + kind)}</button>`)}</div>` : ''}${['image', 'video'].includes(card.kind) && !desk.view.holds(card) ? html`<awiw-canvas-larger .desk=${desk} .card=${card} .clock=${this.#clock} .changed=${kindOf(card) === 'join' && this.#seesCuts} @make=${(event: CustomEvent<Record<string, unknown>>) => this.#make(event.detail)} @near=${this.#near}></awiw-canvas-larger>` : ''}${this.#save()}</nav>`;
  }
  /** What the card made, to have outside the canvas: listed in Assets, or as a file. */
  #save() {
    const { desk } = this, card = this.#card, shown = desk.media(card), own = desk.view.result(card);
    if (!shown || kindOf(card) === 'person') return '';
    const made = own?.status === 'done' ? own.fileId || (own.promptId ? own.promptId + ':' + own.index : '') : '', kept = Boolean(made && desk.board!.kept?.[made]);
    return html`<div class="next"><small>${say('save')}</small>${made ? html`<button type="button" class="quiet" @click=${() => desk.go(kept ? desk.openInLibrary(card) : desk.keepInLibrary(card, true))}>${say(kept ? 'inAssets' : 'toAssets')}</button>` : ''}<a class="quiet" href=${shown.url} download=${nameOf(desk, card)}>${tr('download')}</a></div>`;
  }
  render() {
    if (!this.width) return '';
    const { desk } = this, ground = this.#layout(), { u, big, mats, line, under, side, matsEnd } = ground, earlier = this.#earlier!, card = this.#card, kind = kindOf(card), join = kind === 'join', add = kind in DIRECT_ROLES && !desk.view.holds(card) && (!join || this.choosing), top = 5 * u, tall = join ? big.y + big.h - top : ground.height - 7 * u;
    return html`<div class="all ${earlier.hot ? 'busy-with' : ''} ${this.#star.aside ? 'aside' : ''}" style="--wide:${ground.width}px;--high:${ground.height}px;--aside:${ASIDE}" role="dialog" aria-label=${nameOf(desk, card)}>
      <canvas class="threads"></canvas>${repeat(mats, row => row.row.wire.id, row => this.#mat(row, big))}${add ? this.#addTo(join ? { x: Math.min(line.x + Math.max(0, this.#addAt - 8 * u), line.x + line.w - 18 * u), y: line.y - .6 * u } : { x: earlier.rows.length ? SIDE * u : Math.max(SIDE * u, big.x - 17 * u), y: matsEnd }) : ''}
      ${this.#big(big)}<canvas class="threads"></canvas>${earlier.rows.length ? html`<canvas class="threads lights"></canvas>` : ''}
      <section class="side ${join ? 'over-line' : ''}" style="left:${side.x}px;width:${side.w}px;top:${top}px;height:${tall}px"><div class="room ${this.scripting ? 'whole' : ''}">${this.#side()}</div></section>${this.#line(line)}${this.#strip(big, u, under)}${earlier.view(ground)}${earlier.line(ground)}${this.#uses(Math.min(side.x + side.w + 4 * u, ground.width - 8.4 * u), big.y)}
      <button type="button" class="pill peek" title=${say('peekHint')} @pointerdown=${this.#hold}>${say('peek')}</button>
      <button type="button" class="pill shut" @click=${this.shut}>${say('close')}</button></div>`;
  }
}
const hasTakes = (from: OpenCard) => Boolean(from.desk.board!.takes?.[from.desk.opened]?.length);
customElements.define('awiw-canvas-open-card', OpenCard);
declare global { interface HTMLElementTagNameMap { 'awiw-canvas-open-card': OpenCard } }
