// Videos joined by hand, played as they lie before anything is made: which cut is on, how far the clock is, and every sound at its
// place and its loudness. The film made on the server follows the same rules (shared/canvas-direct-join.js).
import type { Board, CaptionLine, Card, Facts, JoinWords, Shown, Size, Take, Wire } from '../../data/director-types.ts';
import { shownTake } from '../../data/director-board.ts';
import { captionLines, captionRow, CAPTIONS, cutsOf, cutZero, darkAt, decibels, FADE, filmLyrics, heardSeconds, heardUse, lengthOf, levelOf, SEAM_SECONDS, soundSpan, soundZero } from '../../../shared/canvas-direct-join.js';
import { spoken } from '../../../shared/spoken-lines.js';
import type { Desk } from './desk.ts';
import { materials, useOf } from './direct.ts';

export type Cut = { wire: Wire; card: Card; shown: Shown | null; ready: boolean; size?: Size; fps: number; all: number; a: number; b: number; at: number; seconds: number; talks: boolean };
export type Laid = { wire: Wire; card: Card; shown: Shown | null; seconds: number; loud?: number; skip: number };
type Span = { at: number; seconds: number; from: number; loop: boolean; whole: number };
const DUCKED = 10 ** (-8 / 20), between = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
/** Where the picture lies in its window, in parts of it: a cut of another shape has black beside it, as in the film. */
export function pictureIn({ videoWidth, videoHeight, clientWidth, clientHeight }: HTMLVideoElement): [number, number, number, number] {
  const by = videoWidth / videoHeight / (clientWidth / clientHeight) || 1, w = Math.min(1, by), h = Math.min(1, 1 / by); return [(1 - w) / 2, (1 - h) / 2, w, h];
}
/** Shows only a part of a cut, as large as the whole of it was. */
export function showPart(video: HTMLVideoElement, box?: [number, number, number, number]) {
  const { style } = video; if (!box) { style.transform = style.transformOrigin = style.clipPath = ''; return; }
  const [x, y, w, h] = pictureIn(video), [left, top, wide, high] = box, per = (value: number) => value * 100 + '%';
  style.transformOrigin = `${per(x)} ${per(y)}`; style.transform = `scale(${1 / wide}) translate(${per(-w * left)}, ${per(-h * top)})`;
  style.clipPath = `inset(${per(y + h * top)} ${per(1 - x - w * (left + wide))} ${per(1 - y - h * (top + high))} ${per(x + w * left)})`;
}
/** Everything a film is made of, as one line of text: the same line is the same film. */
const bareOf = (wires: Partial<Wire>[], settings: Card['settings'] = {}, care: string[] = []) => JSON.stringify([wires.map(({ from, role, use, seam, mute, put, view }) => [role, from, use || 0, seam || 0, Boolean(mute), put ? [put.id, put.off, put.len, put.from] : 0, view?.box || 0]), Object.entries(settings.levels || {}).sort(), Boolean(settings.fade), [...care].sort()]);
/** What is written in it: none of it counts while no captions are. */
const wordsOf = ({ captions = CAPTIONS[0], captionLook = 'plain', captionAt, captionLang = '', captionRows = [], titled }: NonNullable<Card['settings']> = {}, lyrics = '') => JSON.stringify([Boolean(titled), captions === CAPTIONS[0] ? 0 : [lyrics, captionAt ?? captions, captionLook, captionLang, captionRows.map(row => JSON.stringify(row)).sort()]]);
const lookOf = (wires: Partial<Wire>[], settings?: Card['settings'], care?: string[], lyrics?: string) => bareOf(wires, settings, care) + wordsOf(settings, lyrics);
export const joinLook = (board: Board, card: Card) => lookOf(board.wires.filter(wire => wire.to === card.id), card.settings, card.care, filmLyrics(board, card.id));
export const takeLook = (take: Take) => lookOf(take.wires || [], take.settings, take.care, take.lyrics);
/** Only what is written in it differs from this take: its picture is the same. */
export const sameBare = (board: Board, card: Card, take: Take) => bareOf(board.wires.filter(wire => wire.to === card.id), card.settings, card.care) === bareOf(take.wires || [], take.settings, take.care);

export class JoinClock {
  /** Seconds into the film, and whether it is running. */
  t = 0; on = false;
  /** The finished film, while that is what is seen: the clock is then its own. */
  film: HTMLVideoElement | null = null;
  /** The cut that is picked, by its card. */
  sel = '';
  /** The cut a part is being chosen of: all of it is seen. */
  whole = '';
  readonly desk: Desk;
  readonly #card: () => Card | undefined;
  /** The video elements of the cuts, by their card. */
  readonly #video: (id: string) => HTMLVideoElement | null;
  /** Something moved: what stands around it is drawn again. */
  readonly told: () => void;
  readonly #beds = new Map<string, HTMLAudioElement>();
  /** What will be written in the film, once it is known. */
  words: JoinWords | null = null;
  /** The lettering the pointer rests on, seen before it is chosen. */
  trying = '';
  #lined: { of: unknown[]; lines: CaptionLine[] } = { of: [], lines: [] };
  #facts: Record<string, Facts> = {}; #asked = ''; #live = ''; #worded = ''; #soon?: ReturnType<typeof setTimeout>;
  constructor(desk: Desk, card: () => Card | undefined, video: (id: string) => HTMLVideoElement | null, told: () => void) { this.desk = desk; this.#card = card; this.#video = video; this.told = told; }

  /** How long each video and sound is, asked again when one of them became another. */
  read() {
    const card = this.#card(); if (!card) return; const rows = materials(this.desk.board!, card), key = rows.map(row => this.desk.media(row.card)?.key || '').join('|'); if (key === this.#asked) return;
    this.#asked = key; void this.desk.boards.clipFacts(rows.filter(row => this.desk.media(row.card)).map(row => row.card.id)).then(facts => { if (this.#asked === key) { this.#facts = facts; this.told(); } }, this.desk.report);
  }
  /** Called with every picture on the screen. */
  follow?: () => void;
  /** The words are asked for again a moment after what they stand on changed; where and how they are written changes nothing of them. */
  readWords() {
    const card = this.#card(), { board } = this.desk; if (!card || this.film) return; const rows = materials(board!, card), media = rows.map(row => this.desk.media(row.card)?.key || ''), { captions = 'none', titled } = card.settings || {}, none = captions === 'none' && !titled, key = none ? '' : JSON.stringify([media, captions === 'none', titled, rows.map(({ wire, card: from }) => [wire.role, from.title, wire.use || useOf(board!, from), wire.mute, wire.put, board!.songs?.[from.id]?.lines?.length, wire.role === 'song' && from.settings?.lyrics])]); if (key === this.#worded) return;
    this.#worded = key; clearTimeout(this.#soon); if (none) { this.words = null; return; }
    this.#soon = setTimeout(() => { void this.desk.boards.filmWords(card.id).then(words => { if (this.#worded === key) { this.words = words; this.told(); } }, this.desk.report); }, 400);
  }
  /** The captions of the card are written at all. */
  get captioned() { const { captions = CAPTIONS[0] } = this.#card()?.settings || {}; return captions !== CAPTIONS[0]; }
  get #zeros() { const { cuts } = this; return new Map<string, number>([...cuts.map(cut => [cut.card.id, cutZero(cut)] as const), ...this.sounds.map(sound => [sound.card.id, soundZero(this.span(sound, cuts), sound.skip)] as const)]); }
  /** The captions as they stand on the card now, on the clock of the film. */
  get lines(): CaptionLine[] {
    const { settings } = this.#card() || {}; if (!this.words || !this.captioned) return []; const zeros = this.#zeros, { seconds } = this, of = [this.words, settings!.captionRows, settings!.captionLang, seconds, JSON.stringify([...zeros])];
    if (of.some((value, at) => value !== this.#lined.of[at])) this.#lined = { of, lines: captionLines(this.words.lines, settings, zeros, seconds) as CaptionLine[] }; return this.#lined.lines;
  }
  get lineNow() { return this.lines.filter(line => this.t >= line.from && this.t < line.to + .35).at(-1); }
  /** Something of a caption is changed on the card. */
  write(line: CaptionLine, change: { words?: Record<string, string>; from?: number; to?: number; gone?: boolean }) { const card = this.#card(); if (!card) return; this.desk.setValues(card, { captionRows: captionRow(card.settings, line, { words: change.words, from: change.from, to: change.to, gone: change.gone }, this.#zeros) }); this.told(); }
  get cuts(): Cut[] {
    const { desk } = this, board = desk.board!, card = this.#card(); if (!card) return [];
    return cutsOf(materials(board, card).filter(row => row.role === 'clip').map(({ wire, card: from }) => {
      const shown = desk.media(from), { fps = 24, frames = 0, size } = shown ? this.#facts[from.id] || {} : {}; return { wire, card: from, shown, size, ready: Boolean(shown && frames), fps, frames, use: useOf(board, from), talks: !wire.mute && spoken(shownTake(board, from.id)?.settings.prompt || '').lines.length > 0 };
    })) as unknown as Cut[];
  }
  get sounds(): Laid[] {
    const { desk } = this, board = desk.board!, card = this.#card(); if (!card) return [];
    return materials(board, card).filter(row => row.role !== 'clip').map(({ wire, card: from }) => { const shown = desk.media(from), { fps = 24, seconds = 0, loud } = shown ? this.#facts[from.id] || {} : {}, use = heardUse(wire, useOf(board, from)); return { wire, card: from, shown, seconds: heardSeconds({ use, seconds, fps }) as number, loud, skip: use ? use[0] / fps : 0 }; });
  }
  span(sound: Laid, cuts = this.cuts): Span { return soundSpan(sound, cuts) as Span; }
  get seconds() { return lengthOf(this.cuts) as number; }
  cutAt(t: number, cuts = this.cuts) { return cuts.filter(cut => cut.ready && cut.at <= t + 1e-6).at(-1) || cuts.find(cut => cut.ready); }

  // --- playing it ----------------------------------------------------------
  #bed(sound: Laid) { let bed = this.#beds.get(sound.card.id); if (!bed || bed.dataset.key !== sound.shown!.key) { bed?.pause(); bed = new Audio(sound.shown!.url); bed.dataset.key = sound.shown!.key; this.#beds.set(sound.card.id, bed); } return bed; }
  hush() { for (const cut of this.cuts) this.#video(cut.card.id)?.pause(); for (const bed of this.#beds.values()) bed.pause(); }
  /** Only the cut that is on is seen; standing still, at this frame of it. */
  show(frame?: number) {
    const { cuts } = this, live = this.cutAt(this.t, cuts); if (!live) return;
    for (const cut of cuts) { const video = this.#video(cut.card.id); if (!video) continue; video.classList.toggle('see', cut === live); showPart(video, cut.card.id === this.whole ? undefined : cut.wire.view?.box); if (!this.on) video.style.filter = ''; }
    const video = this.#video(live.card.id); if (video && !this.on) video.currentTime = ((frame ?? live.a + (this.t - live.at) * live.fps) + .5) / live.fps;
  }
  seek(t: number) {
    const { cuts } = this; this.t = between(t, 0, Math.max(0, this.seconds - 1 / 24));
    if (this.film) { this.film.currentTime = this.t; return this.told(); }
    if (this.on) { this.hush(); const cut = this.cutAt(this.t, cuts), video = cut && this.#video(cut.card.id); if (video) { video.currentTime = (cut.a + (this.t - cut.at) * cut.fps + .5) / cut.fps; void video.play().catch(() => {}); this.#live = cut.card.id; } }
    this.show(); this.told();
  }
  get running() { return this.film ? !this.film.paused : this.on; }
  roll(on = !this.running) { if (this.film) { if (on) void this.film.play().catch(() => {}); else this.film.pause(); return; } if (!this.cuts.some(cut => cut.ready)) on = false; this.on = on; if (!on) { this.hush(); this.told(); return; } if (this.t >= this.seconds - .1) this.t = 0; this.seek(this.t); }
  stop() { clearTimeout(this.#soon); this.#worded = ''; this.on = false; this.hush(); this.#beds.clear(); }
  /** Follows the video that is seen into the next cut, and keeps every sound at its place. */
  tick() {
    if (this.film) { this.t = this.film.currentTime; return; }
    if (!this.on) return; const card = this.#card(); if (!card) return this.stop();
    const { cuts, sounds } = this, live = cuts.filter(cut => cut.ready), at = live.findIndex(cut => cut.card.id === this.#live), cut = live[at], next = live[at + 1], video = cut && this.#video(cut.card.id), of = (one: Cut) => this.#video(one.card.id); if (!video) return this.roll(false);
    // (As loud among themselves as in the film; the loudest sets how far all come down, since nothing plays louder than it is.)
    const own = 10 ** (decibels(card.settings?.levels?.own ?? 100) / 20), loud = sounds.map(row => 10 ** (decibels(levelOf(card.settings, row.wire), row.loud) / 20)), top = Math.max(1, own, ...loud), left = cut.b / cut.fps - video.currentTime, dark = (one: Cut, t: number) => card.settings?.fade && (one === live[0] && t < one.at + one.seconds / 2 || one === live.at(-1)) ? darkAt(t, this.seconds) as number : 0, volume = (one: Cut) => one.wire.mute ? 0 : own / top * (1 - dark(one, this.t));
    if (!video.seeking) this.t = cut.at + between(video.currentTime - cut.a / cut.fps, 0, cut.seconds); video.style.filter = card.settings?.fade ? `brightness(${1 - darkAt(this.t, this.seconds)})` : ''; video.volume = volume(cut);
    if (next?.wire.seam === 'j' && left < SEAM_SECONDS && next.a / next.fps >= left) { const early = of(next)!; if (early.paused) { early.currentTime = next.a / next.fps - left; early.volume = volume(next); void early.play().catch(() => {}); } }
    if (left <= .02 || video.ended) {
      if (!next) { this.roll(false); this.t = 0; this.show(); return this.told(); }
      const following = of(next)!; if (following.paused) { following.currentTime = (next.a + .5) / next.fps; void following.play().catch(() => {}); }
      this.#live = next.card.id; this.t = next.at; this.show(); if (next.wire.seam === 'l' && !video.ended) setTimeout(() => { if (this.#live !== cut.card.id) video.pause(); }, SEAM_SECONDS * 1000); else video.pause();
    }
    const quiet = cut.talks && card.care?.includes('duck') ? DUCKED : 1;
    sounds.forEach((sound, index) => {
      if (!sound.shown || !sound.seconds) return; const span = this.span(sound, cuts), bed = this.#bed(sound), at = this.t - span.at; if (at < 0 || at >= span.seconds) return bed.pause();
      const want = sound.skip + (span.from + at) % sound.seconds; bed.volume = between(loud[index] / top * quiet * Math.min(1, (span.seconds - at) / FADE.out, at / FADE.in + .1), 0, 1);
      if (bed.paused) { bed.currentTime = want; void bed.play().catch(() => {}); } else if (Math.abs(bed.currentTime - want) > .3) bed.currentTime = want;
    });
  }
}
