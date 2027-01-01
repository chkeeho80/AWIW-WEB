// My channel: every film uploaded to YouTube in one row under the pointer. A film is pressed to read and change its words, the count of
// views turns the row into bars, the door on the left holds the library films that are not there yet. Where things stand is row.ts.
import { LitElement, html, nothing } from 'lit';
import { keyed } from 'lit/directives/keyed.js';
import { repeat } from 'lit/directives/repeat.js';
import { koEn as L } from '../../../shared/i18n.js';
import { channelFilms, filmStill, notUploaded, youtubeStatus, type ChannelFilm } from '../../data/youtube.ts';
import { original, thumbnail } from '../../data/library-media.ts';
import { getTrack, junk, type Track } from '../../data/library-tracks.ts';
import { isAbort } from '../../data/live.ts';
import { base, motionReduced } from '../../parts/base.ts';
import { controls } from '../../parts/controls.ts';
import { sideMenuEdge, zoomOf } from '../../parts/side-menu.ts';
import { loading } from '../../parts/loading/loading.ts';
import './film.ts';
import type { Shown } from './film.ts';
import { reviewWindow } from './review.ts';
import { FLOOR, DOOR, WINDOW, filmAt, filmPage, newRow, restRow, shapeOf, viewBars, type Box, type Rest } from './row.ts';
import { forget, sending, type Sending } from './sending.ts';
import { styles } from './styles.ts';
import { dayOf, lengthOf, number, plainTitle, restOfTitle, shortTitle, whyOf } from './words.ts';

type Context = { chooseAsset(request: { mediaType: 'video' }): Promise<{ assetId: string } | null> };
/** rest: the row · views: the bars · new: films not uploaded yet · film: one film and its words */
type Mode = 'rest' | 'views' | 'new' | 'film';
/** One film as it stands on the page. */
type Item = { id: string; title: string; shape: number; film: ChannelFilm | null; asset: string | null; about: string };
type Nodes = { film: HTMLElement; picture: HTMLElement; name: HTMLElement; label: HTMLElement; count: HTMLElement };
type Moving = { at: Map<string, { x: number; w: number }>; h: number; bottom: number };

const dateOf = (film: ChannelFilm) => film.videoPublishedAt ?? film.publishedAt ?? '';
const titleOf = (name = '') => { const plain = name.replace(/\.[a-z0-9]{2,4}$/i, ''); return junk.test(plain) ? '' : plain; };
const SETTLE = 720;

export class MyChannel extends LitElement {
  static styles = [base, controls, styles];
  static properties = { mode: { state: true }, openId: { state: true }, find: { state: true }, news: { state: true }, now: { state: true }, reviewing: { state: true } };
  declare context: Context;
  declare private mode: Mode;
  declare private openId: string;
  declare private find: string;
  /** Library films not on the channel; null while they are read. */
  declare private news: Item[] | null;
  declare private now: Sending | null;
  declare private reviewing: boolean;
  #films: Item[] = [];
  #shown: Item[] = [];
  #stops: (() => void)[] = [];
  #reads = new AbortController();
  #nodes = new Map<string, Nodes>();
  #size = { width: 0, height: 0 };
  #sized = new ResizeObserver(() => this.#measure());
  // The resting row: its window's first film, where the pointer last chose a film, and the way there.
  #from = 0; #pointer: number | null = null; #goal: Rest | null = null; #moving: Moving | null = null; #frame = 0; #then = 0; #turned = 0; #was: Mode | '' = '';
  // The other ways of looking slide sideways.
  #slide = 0; #slideTo: number | null = null; #length = 0; #center = false;
  #wheel = 0; #still: { x: number; y: number } | null = null;
  #spans: { id: string; x: number; w: number }[] = [];

  constructor() { super(); this.mode = 'rest'; this.openId = ''; this.find = ''; this.news = null; this.now = null; this.reviewing = true; }
  connectedCallback() {
    super.connectedCallback();
    this.#reads = new AbortController();
    this.#stops = [youtubeStatus.subscribe(() => this.requestUpdate()), channelFilms.subscribe(() => { this.#take(); this.requestUpdate(); }), sending.subscribe(now => this.#sent(now))];
    channelFilms.refresh(); this.#sized.observe(this); addEventListener('keydown', this.#keys);
  }
  disconnectedCallback() {
    super.disconnectedCallback();
    for (const stop of this.#stops) stop();
    this.#reads.abort(); this.#sized.disconnect(); cancelAnimationFrame(this.#frame); this.#frame = 0; removeEventListener('keydown', this.#keys);
  }

  /** The films as YouTube gave them, the newest first. */
  #take() {
    const films = channelFilms.get().data?.films ?? [];
    this.#films = [...films].sort((a, b) => dateOf(b).localeCompare(dateOf(a))).map(film => ({ id: film.videoId, title: film.title, shape: shapeOf(film), film, asset: film.assetId, about: restOfTitle(film.title) || (dateOf(film) ? dayOf(dateOf(film)) : '') }));
  }
  #sent(now: Sending | null) {
    const before = this.now;
    this.now = now;
    if (now && now.id !== before?.id) this.reviewing = true;
    if (now?.state === 'done' && before?.state !== 'done') channelFilms.nudge();
  }
  #measure() {
    const width = this.clientWidth - this.#edge(), height = this.clientHeight;
    if (width === this.#size.width && height === this.#size.height) return;
    this.#size = { width, height }; this.#lay(true);
  }
  /** Beside the menu, whether it floats over the page or has a column of its own. */
  #edge() { const edge = sideMenuEdge(this); return edge ? edge + 16 : 6; }

  /* ---------- where everything stands ---------- */

  #put(item: Item, box: Box, kind: string, playing = false) {
    const nodes = this.#nodes.get(item.id);
    if (!nodes) return;
    const { film, picture, name } = nodes, { x, w, h, picture: tall, bottom } = box, wide = tall * item.shape, away = x > this.#size.width + 300 || x + w < -300 || w <= 0;
    film.style.cssText = `left:${x}px;width:${w}px;height:${h}px;bottom:${bottom}px;visibility:${away ? 'hidden' : 'visible'}`;
    // A bar cuts its picture a little above the middle, where faces mostly are.
    picture.style.cssText = `width:${wide}px;height:${tall}px;transform:translate(${(w - wide) / 2}px,${tall - h - Math.max(0, Math.min(tall - h, tall * .35 - h / 2))}px)`;
    film.className = 'film ' + kind; film.tabIndex = away ? -1 : 0; name.style.width = Math.max(w, 200) + 'px';
    if (!away) this.#draw(item, picture);
    this.#play(item, picture, playing);
  }
  /** A picture is asked for once its film comes near. */
  #draw(item: Item, picture: HTMLElement) {
    if (picture.firstElementChild) return;
    if (!item.film) {
      // A library film shows its own first frame, sharp at any size, over its small preview.
      const video = Object.assign(document.createElement('video'), { src: original(item.id) + '#t=0.1', poster: thumbnail(item.id), preload: 'metadata', muted: true, loop: true, playsInline: true });
      picture.append(video); return;
    }
    const image = Object.assign(new Image(), { alt: '', decoding: 'async', draggable: false, src: filmStill(item.id, item.shape < 1) });
    image.onerror = () => { image.onerror = null; if (item.asset) image.src = thumbnail(item.asset); else image.remove(); };
    picture.append(image);
  }
  #play(item: Item, picture: HTMLElement, playing: boolean) {
    const video = picture.querySelector('video');
    if (!item.film) { if (playing && !motionReduced()) void video?.play().catch(() => {}); else video?.pause(); return; }
    if (!playing || !item.asset || motionReduced()) { video?.remove(); return; }
    if (video) return;
    const made = Object.assign(document.createElement('video'), { src: original(item.asset), muted: true, loop: true, playsInline: true });
    made.onerror = () => { made.remove(); item.asset = null; };
    picture.append(made); void made.play().catch(() => {});
  }
  #say(node: HTMLElement | undefined, text: string, x: number, bottom: number, width = 200, on = false) {
    if (!node) return;
    node.style.cssText = `left:${x}px;bottom:${bottom}px;max-width:${width}px;opacity:${text && x > -4 && x < this.#size.width ? 1 : 0}`; node.textContent = text; node.classList.toggle('on', on);
  }
  #hide(item: Item) { const nodes = this.#nodes.get(item.id); if (!nodes) return; nodes.film.style.visibility = 'hidden'; nodes.film.tabIndex = -1; nodes.label.style.opacity = nodes.count.style.opacity = '0'; this.#play(item, nodes.picture, false); }

  #lay(at_once = false) {
    const stage = this.renderRoot.querySelector<HTMLElement>('.stage'), size = this.#size;
    if (!stage || !size.width) return;
    const { mode } = this, shown = this.#shown, open = shown.findIndex(item => item.id === this.openId), turned = this.#was !== mode;
    stage.style.left = this.#edge() + 'px'; stage.classList.toggle('now', at_once); stage.classList.toggle('is-film', mode === 'film'); stage.classList.toggle('is-views', mode === 'views');
    const kept = new Set(shown.map(item => item.id));
    for (const item of [...this.#films, ...this.news ?? []]) if (mode === 'new' ? item.film : !kept.has(item.id) && !(mode === 'film' && item.id === this.openId)) this.#hide(item);
    if (turned) { this.#slide = 0; this.#slideTo = null; this.#center = mode === 'film'; this.#pointer = null; this.#turned = performance.now() + SETTLE; }
    if (mode !== 'rest') { stage.classList.remove('live'); cancelAnimationFrame(this.#frame); this.#frame = 0; }
    const door = stage.querySelector<HTMLElement>('.door');
    if (mode === 'rest') {
      this.#goal = restRow({ shapes: shown.map(item => item.shape), open: Math.max(0, open), from: this.#from, pointer: this.#pointer, stage: size });
      this.#from = this.#goal.from;
      if (shown.length) this.#head(stage, turned || at_once);
      if (door) door.style.cssText = shown.length ? `width:${DOOR}px;height:${this.#goal.h}px;bottom:${this.#goal.bottom}px` : `width:${DOOR}px;height:${size.height - FLOOR}px;bottom:${FLOOR}px`;
    } else {
      if (door) door.style.cssText = `width:0;height:${size.height - FLOOR}px;bottom:${FLOOR}px`;
      if (mode === 'views') {
        const { boxes, length } = viewBars({ shapes: shown.map(item => item.shape), views: shown.map(item => Number(item.film?.viewCount) || 0), stage: size });
        this.#spread(shown, boxes, length, (item, box) => { this.#put(item, box, 'bar'); this.#say(this.#nodes.get(item.id)?.label, plainTitle(item.title), box.x, 44, box.w); this.#say(this.#nodes.get(item.id)?.count, number(item.film?.viewCount), box.x, FLOOR + box.h + 8); });
      } else if (mode === 'new') {
        const news = this.news ?? [], { boxes, length } = newRow({ shapes: news.map(item => item.shape), stage: size });
        this.#spread(news, boxes, length, (item, box) => this.#put(item, box, 'on'));
      } else this.#page(shown, open);
    }
    this.#was = mode;
    for (const tick of stage.querySelectorAll<HTMLElement>('.time i')) tick.classList.toggle('in', this.#spans.some(({ id, x, w }) => id === tick.dataset.tick && x + w > 0 && x < size.width));
  }
  #spread(items: Item[], boxes: Box[], length: number, put: (item: Item, box: Box) => void) {
    this.#length = length; this.#slide = Math.max(0, Math.min(this.#slide, length - this.#size.width + 34));
    this.#spans = items.map((item, index) => { const box = { ...boxes[index]!, x: boxes[index]!.x - this.#slide }; put(item, box); return { id: item.id, x: box.x, w: box.w }; });
  }
  #page(shown: Item[], open: number) {
    const item = this.#item();
    if (!item) return;
    const { large, words, slots, gap, boxes, length } = filmPage({ shapes: shown.map(each => each.shape), open, shape: item.shape, stage: this.#size });
    if (this.#center && open >= 0) this.#slide = slots[open]!.x + slots[open]!.w / 2 - this.#size.width / 2;
    this.#center = false;
    this.#spread(shown, slots.map(slot => ({ ...slot, h: 0, picture: 0, bottom: 0 })), length, (each, slot) => {
      const index = shown.indexOf(each), here = index === open, { label, count } = this.#nodes.get(each.id) ?? {};
      if (!here) this.#put(each, { ...boxes[index]!, x: slot.x }, 'small');
      this.#say(label, plainTitle(each.title), slot.x, 44, slot.w + gap - 6, here); if (count) count.style.opacity = '0';
    });
    this.#put(item, large, 'on', true);
    const page = this.renderRoot.querySelector<HTMLElement>('awiw-channel-film');
    if (page) { page.style.left = words.left + 'px'; page.style.bottom = words.bottom + 'px'; }
  }

  /* ---------- the resting row moves ---------- */

  /** Sets off to the goal: by CSS when the row comes back from another way of looking, by frames while the hand is on it. */
  #head(stage: HTMLElement, settled: boolean) {
    const goal = this.#goal!;
    if (settled || !this.#moving || performance.now() < this.#turned || motionReduced()) {
      cancelAnimationFrame(this.#frame); this.#frame = 0; stage.classList.remove('live');
      this.#moving = { at: new Map(this.#shown.map((item, index) => [item.id, { x: goal.x[index]!, w: goal.w[index]! }])), h: goal.h, bottom: goal.bottom };
      this.#paint(true); return;
    }
    stage.classList.add('live');
    this.#shown.forEach((item, index) => { if (!this.#moving!.at.has(item.id)) this.#moving!.at.set(item.id, { x: goal.x[index]!, w: goal.w[index]! }); });
    if (!this.#frame) { this.#then = performance.now(); this.#frame = requestAnimationFrame(this.#step); }
  }
  #step = (time: number) => {
    const goal = this.#goal!, moving = this.#moving!, share = 1 - Math.exp(-Math.min(50, time - this.#then) / 95);
    this.#then = time;
    let far = 0;
    const closer = (from: number, to: number) => { far = Math.max(far, Math.abs(to - from)); return from + (to - from) * share; };
    this.#shown.forEach((item, index) => { const at = moving.at.get(item.id)!; at.x = closer(at.x, goal.x[index]!); at.w = closer(at.w, goal.w[index]!); });
    moving.h = closer(moving.h, goal.h); moving.bottom = closer(moving.bottom, goal.bottom);
    const there = far < .4;
    if (there) this.#shown.forEach((item, index) => { moving.at.set(item.id, { x: goal.x[index]!, w: goal.w[index]! }); });
    this.#frame = there ? 0 : requestAnimationFrame(this.#step);
    this.#paint(there);
  };
  #paint(settled: boolean) {
    const goal = this.#goal!, { at, h, bottom } = this.#moving!, T = this.#size.width, many = this.#films.length > WINDOW;
    let month = '', year = '', before: { node: HTMLElement; x: number } | null = null;
    this.#spans = this.#shown.map((item, index) => ({ id: item.id, x: goal.x[index]!, w: goal.w[index]! }));
    this.#shown.forEach((item, index) => {
      const { x, w } = at.get(item.id)!, to = goal.x[index]!, seen = to < T + 9 && to + goal.w[index]! > DOOR - 9;
      if (!seen && (x > T + 9 || x + w < DOOR - 9)) return this.#hide(item);
      this.#put(item, { x, w, h, picture: h, bottom }, item.id === this.openId ? 'on' : '', settled && item.id === this.openId);
      const nodes = this.#nodes.get(item.id); if (!nodes) return;
      nodes.count.style.opacity = '0';
      // A month is written once, under its first film on show; the year too where there are many.
      const date = dateOf(item.film!), own = date.slice(0, 7), first = to >= DOOR && own && own !== month;
      this.#say(nodes.label, first ? new Intl.DateTimeFormat(L('ko', 'en') as string, { month: 'long', ...many && own.slice(0, 4) !== year ? { year: 'numeric' } : {} }).format(new Date(date)) : '', x, bottom - 34);
      if (first) { if (before && to - before.x < 88) before.node.style.opacity = '0'; before = { node: nodes.label, x: to }; month = own; year = own.slice(0, 4); }
    });
  }

  /* ---------- the hand ---------- */

  #at(event: MouseEvent) { const box = this.renderRoot.querySelector('.stage')!.getBoundingClientRect(), zoom = zoomOf(this); return { x: (event.clientX - box.left) / zoom, up: (box.bottom - event.clientY) / zoom }; }
  #pointed = (event: PointerEvent) => {
    if (this.mode !== 'rest' || !this.#goal || event.pointerType === 'touch') return;
    const { x, up } = this.#at(event);
    // After the wheel turned the row the resting hand chooses nothing until it really moves.
    if (up < FLOOR || this.#still && Math.hypot(event.clientX - this.#still.x, event.clientY - this.#still.y) < 12) return;
    this.#still = null;
    const item = x < DOOR ? undefined : this.#shown[filmAt(this.#goal, x)];
    if (item && item.id !== this.openId) { this.#pointer = x - DOOR - 3; this.openId = item.id; }
  };
  /** One notch opens the next film; elsewhere it slides the row. */
  #turned_ = (event: WheelEvent) => {
    if (event.composedPath().some(node => (node as Element).localName === 'awiw-channel-film')) return;
    const by = event.deltaY || event.deltaX;
    if (this.mode !== 'rest') {
      if (this.#slideTo === null) { this.#slideTo = this.#slide; requestAnimationFrame(this.#glide); }
      this.#slideTo = Math.max(0, Math.min(this.#length - this.#size.width + 34, this.#slideTo + by * 1.4)); return;
    }
    this.#wheel += by / 100;
    const notches = Math.trunc(this.#wheel); this.#wheel -= notches;
    if (notches) { this.#still = { x: event.clientX, y: event.clientY }; this.#next(notches); }
  };
  #glide = () => {
    if (this.#slideTo === null || this.mode === 'rest' || !this.isConnected) { this.#slideTo = null; return; }
    const before = this.#slide;
    this.#slide = motionReduced() ? this.#slideTo : before + (this.#slideTo - before) * .18;
    this.#lay(true);
    if (Math.abs(this.#slideTo - this.#slide) > 1 && Math.abs(this.#slide - before) > .3) requestAnimationFrame(this.#glide); else this.#slideTo = null;
  };
  #next(by: number) {
    const at = this.#shown.findIndex(item => item.id === this.openId), to = Math.max(0, Math.min(this.#shown.length - 1, at + by));
    if (to === at) return;
    this.#from += to - at; this.#pointer = null; this.openId = this.#shown[to]!.id;
  }
  #keys = (event: KeyboardEvent) => {
    if (event.defaultPrevented || document.querySelector('dialog:modal') || this.renderRoot.querySelector('awiw-dialog[open]')) return;
    const typing = event.composedPath().some(node => node instanceof HTMLElement && (node.isContentEditable || node.matches('input, [popover]')));
    if (event.key === 'Escape' && this.mode !== 'rest' && !typing) return this.#back();
    if (typing || !['ArrowLeft', 'ArrowRight'].includes(event.key) || !this.#shown.length || this.mode !== 'rest' && this.mode !== 'film') return;
    event.preventDefault(); this.#center = this.mode === 'film'; this.#next(event.key === 'ArrowLeft' ? -1 : 1);
  };
  #press(item: Item, event: MouseEvent) {
    // While films are still moving the one under the hand is where it will stand, not where it is drawn.
    const meant = this.mode === 'rest' && event.detail && this.#goal ? this.#shown[filmAt(this.#goal, this.#at(event).x)] ?? item : item;
    this.openId = meant.id; this.mode = 'film';
  }
  #back() {
    const uploaded = this.now?.state === 'done' && this.now.film === this.openId ? this.now.job?.result?.videoId : undefined, fresh = this.mode === 'film' && !this.#films.some(item => item.id === this.openId);
    if (this.now?.state === 'done') forget();
    if (fresh && !uploaded) { this.mode = 'new'; return; }
    if (fresh || this.mode === 'new') { this.news = null; this.openId = uploaded ?? this.#films[0]?.id ?? ''; this.#from = 0; }
    this.mode = 'rest';
  }
  #jump = (event: PointerEvent) => {
    const ruler = event.currentTarget as HTMLElement;
    if (event.type === 'pointerdown') ruler.setPointerCapture(event.pointerId); else if (!ruler.hasPointerCapture(event.pointerId)) return;
    const box = ruler.getBoundingClientRect(), share = (event.clientX - box.left) / box.width, place = this.#ruler(), near = this.#shown.reduce((best, item) => Math.abs(place(item) - share) < Math.abs(place(best) - share) ? item : best);
    if (this.mode === 'rest') { this.#from = this.#shown.indexOf(near) - (WINDOW >> 1); this.#pointer = null; this.openId = near.id; this.#lay(); return; }
    const span = this.#spans.find(({ id }) => id === near.id);
    if (span) { this.#slide += span.x + span.w / 2 - this.#size.width / 2; this.#lay(); }
  };
  /** Where a film's day stands on the ruler, the newest at 0. */
  #ruler() {
    const days = this.#films.map(item => Date.parse(dateOf(item.film!)) || 0), newest = days[0] ?? 0, span = newest - (days.at(-1) ?? 0) || 1;
    return (item: Item) => (newest - (Date.parse(dateOf(item.film!)) || 0)) / span;
  }

  /* ---------- films not uploaded yet ---------- */

  async #open() {
    this.mode = 'new'; this.news = null;
    try { this.news = (await notUploaded(new Set(this.#films.map(item => item.asset ?? '')), this.#reads.signal)).map(track => this.#fresh(track.id, track)); }
    catch (error) { if (!isAbort(error)) this.news = []; }
  }
  #fresh(id: string, { name, file, width, height, duration }: Partial<Track>): Item {
    return { id, title: titleOf(name || file), shape: shapeOf({ width: width ?? null, height: height ?? null }), film: null, asset: id, about: [L('아직 올리지 않은 작품', 'Not uploaded yet'), lengthOf(duration)].filter(Boolean).join(' · ') };
  }
  async #choose() {
    const chosen = await this.context.chooseAsset({ mediaType: 'video' });
    if (!chosen || !this.isConnected) return;
    const item = this.#fresh(chosen.assetId, await getTrack(chosen.assetId, this.#reads.signal).catch(() => ({})));
    if (!this.isConnected) return;
    this.news = [item, ...(this.news ?? []).filter(each => each.id !== item.id)]; this.openId = item.id; this.mode = 'film';
  }
  #item() { return this.#films.find(item => item.id === this.openId) ?? this.news?.find(item => item.id === this.openId); }

  /* ---------- drawing ---------- */

  protected willUpdate() {
    const words = this.find.trim().toLocaleLowerCase();
    this.#shown = words ? this.#films.filter(item => item.title.toLocaleLowerCase().includes(words)) : this.#films;
    if (this.mode !== 'rest' && this.mode !== 'views' || this.#shown.some(item => item.id === this.openId)) return;
    this.openId = this.#shown[0]?.id ?? ''; this.#from = 0; this.#pointer = null;
  }
  protected updated() {
    this.#nodes = new Map([...this.renderRoot.querySelectorAll<HTMLElement>('.film')].map(film => [film.dataset.id!, { film, picture: film.querySelector<HTMLElement>('.picture')!, name: film.querySelector<HTMLElement>('.name')!,
      label: film.nextElementSibling as HTMLElement, count: film.nextElementSibling!.nextElementSibling as HTMLElement }]));
    if (this.#size.width) this.#lay(); else this.#measure();
  }
  #film = (item: Item) => html`<button type="button" class="film" data-id=${item.id} aria-label=${item.title || L('이름 없는 작품', 'Untitled')} @click=${(event: MouseEvent) => this.#press(item, event)}
      @focus=${(event: FocusEvent) => { if (this.mode === 'rest' && (event.target as Element).matches(':focus-visible')) { this.#pointer = null; this.openId = item.id; } }}
      @pointerenter=${(event: Event) => { if (!item.film && this.mode === 'new') this.#play(item, (event.currentTarget as Element).querySelector('.picture')!, true); }}
      @pointerleave=${(event: Event) => { if (!item.film && this.mode === 'new') this.#play(item, (event.currentTarget as Element).querySelector('.picture')!, false); }}>
      <span class="picture"></span><span class="name"><b>${shortTitle(item.title) || L('이름 없는 작품', 'Untitled')}</b><span>${item.about}</span></span></button><span class="label"></span><span class="count"></span>`;
  #stillWords() {
    const status = youtubeStatus.get(), { data, error } = channelFilms.get(), again = html`<button type="button" class="word" @click=${() => { youtubeStatus.nudge(); channelFilms.nudge(); }}>${L('다시 읽기', 'Read again')}</button>`;
    if (status.data && !status.data.connected) return html`<p>${L('YouTube와 연결되어 있지 않아요.', 'YouTube is not connected.')}</p><a href="#settings/youtube">${L('설정에서 연결하기', 'Connect in Settings')}</a>`;
    if (!data) return error ? html`<p>${whyOf(error.code) || L('채널을 읽지 못했어요.', 'The channel could not be read.')}</p>${again}` : loading(L('채널을 읽는 중…', 'Reading the channel…') as string);
    if (!data.channel) return html`<p>${L('이 Google 계정에는 YouTube 채널이 없어요.', 'This Google account has no YouTube channel.')}</p>`;
    if (this.mode === 'new') return this.news === null ? loading(L('라이브러리를 보는 중…', 'Looking through the library…') as string) : this.news.length ? nothing : html`<p>${L('아직 올리지 않은 영상이 없어요.', 'Every video is on the channel.')}</p>`;
    if (!this.#films.length) return html`<p>${L('아직 올린 작품이 없어요. 왼쪽 +에서 첫 작품을 올려 보세요.', 'Nothing is here yet. Upload the first film with the + on the left.')}</p>`;
    return this.#shown.length || this.mode === 'film' ? nothing : html`<p>${L('이 제목의 작품은 없어요.', 'No film has that title.')}</p>`;
  }
  render() {
    const { mode } = this, status = youtubeStatus.get().data, { data, error } = channelFilms.get(), channel = status?.connected === false ? null : data?.channel, item = this.#item(), many = this.#films.length > WINDOW, here = Boolean(channel), ruler = this.#ruler();
    const years = this.#films.filter((each, index) => index && dateOf(each.film!).slice(0, 4) !== dateOf(this.#films[index - 1]!.film!).slice(0, 4) || !index), shown: Shown | null = mode === 'film' && item ? { id: item.id, title: item.title, film: item.film } : null;
    return html`<div class="stage" @pointermove=${this.#pointed} @wheel=${{ handleEvent: this.#turned_, passive: true }}>
      ${here ? html`<button type="button" class="door" aria-label=${L('새 작품 올리기', 'Upload a film')} title=${L('새 작품 올리기', 'Upload a film')} ?inert=${mode !== 'rest'} @click=${() => void this.#open()}><i></i></button>
        ${repeat(this.#films, each => each.id, this.#film)}${repeat(this.news ?? [], each => each.id, this.#film)}` : nothing}
      ${here && shown ? keyed(shown.id, html`<awiw-channel-film ?wide=${item!.shape > 1} .shown=${shown} .channelId=${channel!.id} .films=${data!.films} .can=${status?.capabilities ?? {}} @review=${() => { this.reviewing = true; }}></awiw-channel-film>`) : nothing}
      <div class="still" ?hidden=${here && mode !== 'new' && this.#shown.length > 0 || mode === 'film' || mode === 'new' && Boolean(this.news?.length)}>${this.#stillWords()}</div>
      ${here ? html`<div class="band"><b>${channel!.title}</b><span>${L('작품', 'Films')} ${number(this.#films.length)}${data!.next ? '…' : ''}</span>
        <button type="button" aria-pressed=${String(mode === 'views')} ?disabled=${!this.#films.length} @click=${() => { this.mode = mode === 'views' ? 'rest' : 'views'; }}>${L(`${number(channel!.statistics.viewCount)}번 봄`, `${number(channel!.statistics.viewCount)} views`)}</button>
        ${channel!.statistics.hiddenSubscriberCount ? nothing : html`<span>${L('구독', 'Subscribers')} ${number(channel!.statistics.subscriberCount)}</span>`}
        ${mode === 'new' ? html`<button type="button" @click=${() => void this.#choose()}>${L('라이브러리에서 고르기', 'Choose from the library')}</button>` : many ? html`<input class="find" type="search" spellcheck="false" placeholder=${L('제목으로 찾기', 'Find by title')} aria-label=${L('제목으로 찾기', 'Find by title')} .value=${this.find} @input=${(event: Event) => { this.find = (event.target as HTMLInputElement).value; if (mode === 'film') this.mode = 'rest'; }}>` : nothing}
        ${error && data ? html`<button type="button" @click=${() => channelFilms.nudge()}>${L('YouTube에 닿지 못했어요 · 다시 읽기', 'YouTube was not reached · read again')}</button>` : nothing}
        ${many && (mode === 'rest' || mode === 'film') && this.#shown.length ? html`<div class="time" @pointerdown=${this.#jump} @pointermove=${this.#jump}>${this.#films.map(each => html`<i data-tick=${each.id} style=${`left:${ruler(each) * 100}%`}></i>`)}
          ${years.map((each, index) => { const at = ruler(each), next = years[index + 1]; return at > .96 || next && ruler(next) - at < .05 ? nothing : html`<span style=${`left:${at * 100}%`}>${dateOf(each.film!).slice(0, 4)}</span>`; })}</div>` : html`<i class="gap"></i>`}
        ${mode === 'rest' ? nothing : html`<button type="button" data-back @click=${() => this.#back()}>${L('닫기', 'Close')}</button>`}</div>` : nothing}
    </div>${this.reviewing ? reviewWindow(this.now, () => { this.reviewing = false; }) : nothing}`;
  }
}
customElements.define('awiw-my-channel', MyChannel);
