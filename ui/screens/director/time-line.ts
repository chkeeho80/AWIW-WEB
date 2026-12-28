// The line of time under an opened video or sound. Before it is made: how long it is to be, dragged from its end, and where in its
// song it lies. Once made: its own frames, gone through one at a time, or how loud it is, and the stretch of it that is used.
// Nothing is ever cut from the file.
import { css, html } from 'lit';
import type { Card, Shown, Take, Use } from '../../data/director-types.ts';
import { base, emit } from '../../parts/base.ts';
import { kindOf, SONG_STRETCH, VIDEO_MAKERS, videoLength } from '../../../shared/canvas-direct.js';
import { REPAINT, SONG_MODELS, SOUND_MODEL } from '../../../shared/canvas-direct-sound.js';
import { isSound, makerOf, materials, say, useOf } from './direct.ts';
import { carrySideways, pointOn } from './hand.ts';
import { DeskPart, deskStyles } from './part.ts';
import type { Film, Heard } from './reel.ts';
import { filmOf, frameOf, soundOf } from './reel.ts';
import './wave.ts';

type Frames = { min: number; max: number; step: number; offset?: number };
/** Seconds as a person says them. */
export const spell = (all: number) => all < 60 ? say('seconds', { n: all }) : all % 60 ? say('minutesSeconds', { m: Math.floor(all / 60), s: Math.round(all % 60) }) : say('minutes', { m: all / 60 });
const clock = (seconds: number) => { const all = seconds + .05; return `${Math.floor(all / 60)}:${String(Math.floor(all % 60)).padStart(2, '0')}`; };
const EVERY = (most: number) => most > 300 ? 120 : most > 60 ? 30 : 5, LEAST = 10;
const between = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

export class CanvasTimeLine extends DeskPart {
  static properties = { card: { attribute: false }, take: { attribute: false }, media: { attribute: false }, limits: { attribute: false }, planning: { type: Boolean }, held: { state: true }, film: { state: true }, own: { state: true }, song: { state: true } };
  declare card: Card;
  /** The take the pointer rests on: shown as it was made, and not changed. */
  declare take: Take | null;
  /** The video or the sound that is playing above. */
  declare media: HTMLMediaElement | null;
  /** The lengths the model makes. */
  declare limits: { frames: Frames; fps: number } | null;
  /** The next length is being set although there is a video. */
  declare planning: boolean;
  declare held: { seconds?: number; songAt?: number; use?: Use } | null;
  declare film: Film | null;
  declare own: Heard | null;
  declare song: Heard | null;
  static styles = [base, deskStyles, css`
    :host { position: absolute; display: block; touch-action: none; font-size: var(--font-size-open-small); }
    button { padding: 0; border: 0; background: none; cursor: pointer; }
    .line { position: relative; height: calc(var(--u) * 3.1); }
    .all { position: absolute; inset: 0; border-radius: var(--radius-open-small); background: color-mix(in srgb, var(--canvas-ink) 4%, transparent); }
    .all i { position: absolute; top: 0; bottom: 0; padding: calc(var(--u) * 1.7) 0 0 calc(var(--u) * .4); border-left: 1px solid var(--canvas-line); color: var(--canvas-soft); font-size: var(--font-size-open-note); font-style: normal; opacity: .7; }
    .film { position: relative; height: 100%; overflow: hidden; border-radius: var(--radius-open-small); background: var(--canvas-card) center / 100% 100%; cursor: ew-resize; }
    .plan { background: linear-gradient(90deg, color-mix(in srgb, var(--canvas-accent) 16%, transparent), color-mix(in srgb, var(--canvas-accent) 32%, transparent)); cursor: default; }
    .plan img { position: absolute; left: 0; height: 100%; }
    .plan .end { right: 0; left: auto; }
    u { position: absolute; top: 0; bottom: 0; background: var(--canvas-shade-deep); }
    .head { position: absolute; top: 0; bottom: 0; width: 2px; background: var(--canvas-white); pointer-events: none; }
    .grip { position: absolute; z-index: var(--layer-canvas-1); top: calc(var(--u) * -.3); width: calc(var(--u) * 1.1); height: calc(var(--u) * 3.7); margin-left: calc(var(--u) * -.1); cursor: ew-resize; }
    .grip::before { content: ''; position: absolute; left: calc(var(--u) * .25); top: calc(var(--u) * .35); bottom: calc(var(--u) * .35); width: calc(var(--u) * .32); border-radius: var(--radius-pill); background: var(--canvas-accent); transition: top var(--duration-fast), bottom var(--duration-fast); }
    .grip:is(:hover, :focus-visible)::before { top: 0; bottom: 0; }
    .grip.in { margin-left: calc(var(--u) * -1); }
    .grip.in::before { left: auto; right: calc(var(--u) * .1); }
    .sound { position: relative; height: calc(var(--u) * 1.8); margin-top: calc(var(--u) * .3); overflow: hidden; border-radius: var(--radius-open-small); background: color-mix(in srgb, var(--tone) 10%, transparent); }
    .sound.move { cursor: grab; }
    .sound { color: var(--tone); }
    .heard { height: calc(var(--u) * 4.6); }
    .heard .film { background: color-mix(in srgb, var(--canvas-ink) 3%, transparent); color: var(--tone); }
    .heard awiw-canvas-wave { animation: rise .9s .2s var(--ease-out) backwards; }
    .heard .grip { height: calc(var(--u) * 5.2); }
    @keyframes rise { from { transform: scaleY(0); } }
    @container style(--motion:reduced) { .heard awiw-canvas-wave { animation: none; } }
    .heard ~ .say { margin-top: calc(var(--u) * .55); }
    .heard ~ .say .play { min-width: calc(var(--u) * 5); height: calc(var(--u) * 2.3); border-radius: var(--radius-pill); background: var(--canvas-ink); color: var(--canvas-ground); text-align: center; }
    .sound div { height: 100%; }
    .say { display: flex; align-items: center; gap: calc(var(--u) * 1.6); min-height: calc(var(--u) * 1.6); margin-top: calc(var(--u) * .3); color: var(--canvas-soft); white-space: nowrap; }
    :host(.narrow) .say { flex-wrap: wrap; gap: calc(var(--u) * .1) var(--u); } :host(.narrow) .now { min-width: calc(var(--u) * 9.5); }
    :host(.narrow) .range { display: none; }
    .say button { color: var(--canvas-ink); font-weight: var(--weight-medium); }
    .say button:hover { color: var(--canvas-accent); }
    .say b { color: var(--canvas-ink); font-weight: var(--weight-bold); }
    .now { min-width: calc(var(--u) * 11.5); font-variant-numeric: tabular-nums; }
    .play { min-width: calc(var(--u) * 2); text-align: left; }
  `];
  #read = ''; #songRead = ''; #facts: { fps: number; frames: number } | null = null; #frame = 0;
  /** It was stood on a frame: on the last one the browser may say it has ended, which is not the end of a play. */
  #still = false;
  /** Done when its frames are counted: before that nobody knows which is the last. */
  counted: Promise<void> = Promise.resolve();
  constructor() { super(); this.take = null; this.media = null; this.limits = null; this.held = null; this.film = this.own = this.song = null; }
  protected get live() { return Boolean(this.desk.board && this.desk.view.card(this.card.id)); }
  connectedCallback() { super.connectedCallback(); this.#frame = requestAnimationFrame(this.#tick); addEventListener('keydown', this.#keys); }
  disconnectedCallback() { super.disconnectedCallback(); cancelAnimationFrame(this.#frame); removeEventListener('keydown', this.#keys); }

  // --- what is there -------------------------------------------------------
  /** What is shown is a finished video, gone through; else a length is being set. */
  get #heard() { return isSound(this.card); }
  get #made(): Shown | null { const shown = this.desk.media(this.card); return shown?.kind === (this.#heard ? 'audio' : 'video') && !this.planning && !this.desk.view.working(this.card) && !this.take ? shown : null; }
  get #total() { return this.#facts?.frames || Math.max(1, Math.round((this.film?.seconds || this.own?.seconds || 0) * this.#fps)); }
  get #fps() { return this.#facts?.fps || 24; }
  get #use(): Use { return this.held?.use || useOf(this.desk.board!, this.card) || [0, this.#total]; }
  /** The frame on screen. */
  get #at() { return between(Math.floor((this.media?.currentTime || 0) * this.#fps + .01), 0, this.#total - 1); }
  willUpdate() {
    const { desk, card } = this, shown = this.#made, songCard = materials(desk.board!, card).find(row => row.role === 'song')?.card, song = songCard && desk.media(songCard);
    if ((shown?.key || '') !== this.#read) {
      const key = this.#read = shown?.key || '', take = desk.board!.takes?.[card.id]?.find(row => row.id === desk.board!.shown?.[card.id]); this.film = this.own = null; this.#facts = take?.frames ? { frames: take.frames, fps: take.fps || 24 } : take?.seconds && this.#heard ? { frames: Math.round(take.seconds * 24), fps: 24 } : null;
      if (shown) {
        if (!this.#heard) void filmOf(shown).then(film => { if (this.#read === key) this.film = film; }); void soundOf(shown).then(own => { if (this.#read === key) this.own = own; });
        this.counted = desk.boards.clipFacts([card.id]).then(facts => { const { fps, frames } = facts[card.id] || {}; if (this.#read === key && fps && frames) { this.#facts = { fps, frames }; this.requestUpdate(); } }, () => { /* its length then stands for it */ });
      }
    }
    if ((song?.key || '') !== this.#songRead) { const key = this.#songRead = song?.key || ''; this.song = null; if (song) void soundOf(song).then(own => { if (this.#songRead === key) this.song = own; }); }
  }

  // --- the hands -----------------------------------------------------------
  /** The frame on screen, and the last one that is used. */
  get frame() { return this.#at; }
  get last() { return this.#use[1] - 1; }
  toFrame(at: number) { if (this.media) { this.#still = true; this.media.pause(); this.media.currentTime = (between(at, 0, this.#total - 1) + .5) / this.#fps; } }
  #drag(event: PointerEvent, move: (dx: number) => void, done?: () => void) {
    if (!event.button) carrySideways(event, move, () => { done?.(); this.held = null; });
  }
  #save(use: Use) { const { desk, card } = this, whole = use[0] <= 0 && use[1] >= this.#total, take = desk.board!.shown?.[card.id]; if (take) desk.go(desk.boards.use(card.id, take, whole ? null : use)); else desk.set(card, { use: whole ? undefined : use }); }
  #moved(end: 0 | 1, by: number, from = this.#use): Use { const next: Use = [...from]; next[end] = Math.round(end ? between(from[1] + by, from[0] + LEAST, this.#total) : between(from[0] + by, 0, from[1] - LEAST)); return next; }
  #grip = (event: PointerEvent, end: 0 | 1) => { const from = this.#use, wide = this.offsetWidth / this.#total; let use = from; this.#drag(event, dx => { use = this.#moved(end, dx / wide, from); this.held = { use }; this.toFrame(end ? use[1] - 1 : use[0]); }, () => this.#save(use)); };
  #gripKeys = (event: KeyboardEvent, end: 0 | 1) => { const by = ({ ArrowLeft: -1, ArrowRight: 1 } as Record<string, number>)[event.key]; if (!by) return; event.preventDefault(); event.stopPropagation(); const use = this.#moved(end, by * (event.shiftKey ? 10 : 1)); this.toFrame(end ? use[1] - 1 : use[0]); this.#save(use); };
  #go = (event: PointerEvent) => { const [from] = pointOn(this, event), to = (x: number) => this.toFrame(Math.floor(x / this.offsetWidth * this.#total)); to(from); this.#drag(event, dx => to(from + dx)); };
  /** The lengths this card's sound can be asked for: from, to, and by how much at a time. */
  get #lengths(): [number, number, number] { const { seconds, by } = kindOf(this.card) === 'song' ? SONG_MODELS.all[(this.take || this.card).settings?.recipeId as 'yue2'] || SONG_MODELS.all.yue2 : SOUND_MODEL; return [seconds[0], seconds[1], by]; }
  #most() { if (this.#heard) return this.#lengths[1]; const { limits } = this, song = materials(this.desk.board!, this.card).some(row => row.role === 'song'); return limits ? Math.min(videoLength(Infinity, limits.frames, limits.fps).seconds, song ? SONG_STRETCH : Infinity) : 15; }
  #fit(seconds: number) { if (this.#heard) { const [least, most, by] = this.#lengths; return between(Math.round(seconds / by) * by, least, most); } return this.limits ? videoLength(Math.min(seconds, this.#most()), this.limits.frames, this.limits.fps).seconds : Math.round(between(seconds, 1, 15) * 10) / 10; }
  #long = (event: PointerEvent) => { const from = this.#fit(this.card.settings?.seconds || 6), wide = this.offsetWidth / this.#most(); let seconds = from; this.#drag(event, dx => { seconds = this.#fit(from + dx / wide); this.held = { seconds }; }, () => { if (seconds !== from) this.desk.setValues(this.card, { seconds }); }); };
  #longKeys = (event: KeyboardEvent) => { const by = ({ ArrowLeft: -1, ArrowRight: 1 } as Record<string, number>)[event.key]; if (!by || !this.#heard && !this.limits) return; event.preventDefault(); event.stopPropagation(); this.desk.setValues(this.card, { seconds: this.#fit((this.card.settings?.seconds || 6) + by * (this.#heard ? this.#lengths[2] : this.limits!.frames.step / this.limits!.fps)) }); };
  #slide = (event: PointerEvent) => { const { card } = this, from = card.settings?.songAt || 0, wide = this.offsetWidth / this.#most(), last = Math.max(0, (this.song?.seconds || 0) - this.#fit(card.settings?.seconds || 6)); let songAt = from; this.#drag(event, dx => { songAt = Math.round(between(from - dx / wide, 0, last) * 10) / 10; this.held = { songAt }; }, () => { if (songAt !== from) this.desk.setValues(card, { songAt }); }); };
  #slideKeys = (event: KeyboardEvent) => { const by = ({ ArrowLeft: 1, ArrowRight: -1 } as Record<string, number>)[event.key]; if (!by) return; event.preventDefault(); event.stopPropagation(); this.desk.setValues(this.card, { songAt: Math.round(between((this.card.settings?.songAt || 0) + by * (event.shiftKey ? 1 : .1), 0, Math.max(0, (this.song?.seconds || 0) - 2)) * 10) / 10 }); };
  #keys = (event: KeyboardEvent) => {
    const at = event.composedPath()[0], by = ({ ArrowLeft: -1, ArrowRight: 1 } as Record<string, number>)[event.key];
    if (!by || !this.#made || event.defaultPrevented || at instanceof Element && at.matches('textarea, input, [role=slider]')) return;
    event.preventDefault(); this.toFrame(this.#at + by * (event.shiftKey ? 10 : 1) * (this.#heard ? this.#fps : 1));
  };
  play = () => { const { media } = this; if (!media) return; if (media.paused) { const [a, b] = this.#use, at = this.#at; if (at < a || at >= b - 1) media.currentTime = (a + .5) / this.#fps; void media.play().catch(() => {}); } else media.pause(); };
  /** The moment on screen, whole, as a picture card. */
  takeOut = async () => {
    const { desk, card } = this, shown = this.#made!, at = this.#at, time = (at + .5) / this.#fps, name = `${desk.view.titleOf(card)} · ${(at / this.#fps).toFixed(2)}`;
    const file = await desk.boards.addFile(await frameOf(shown, time, name.replace(/[\\/:*?"<>|]+/g, ' ') + '.png')), box = desk.beside(card, 'out', 'image');
    const made = desk.add('image', box, { file }); if (made) desk.set(made, { title: name }); desk.open(card.id); desk.toast(say('frameSaid'));
  };
  /** Only the used stretch is played: a video's over and over, a sound's once. The frame on screen is told. */
  #tick = () => {
    this.#frame = requestAnimationFrame(this.#tick);
    const { media } = this; if (!media || !this.#made || !media.duration) return;
    const [a, b] = this.#use, at = this.#at, total = this.#total, head = this.renderRoot.querySelector<HTMLElement>('.head'), now = this.renderRoot.querySelector('.now'), play = this.renderRoot.querySelector('.play');
    if (this.#heard) { if (!media.paused && at >= b - 1) { media.pause(); media.currentTime = a / this.#fps; } }
    else if (!media.paused && !media.seeking && (at < a || at >= b - 1 && media.currentTime * this.#fps >= b - .3)) media.currentTime = (a + .5) / this.#fps;
    if (!media.paused) this.#still = false;
    if (media.ended && !this.#still && !this.#heard) { media.currentTime = (a + .5) / this.#fps; void media.play().catch(() => {}); }
    if (head) head.style.left = (at + .5) / total * 100 + '%';
    const said = this.#heard ? `${clock(at / this.#fps)} / ${clock(total / this.#fps)}` : say('nowAt', { s: (at / this.#fps).toFixed(2), n: at + 1 }), does = say(media.paused ? 'play' : 'pause'); if (now && now.textContent !== said) now.textContent = said; if (play && play.textContent !== does) play.textContent = does;
  };

  // --- what is seen --------------------------------------------------------
  render() { return this.#made ? this.#gone() : this.#coming(); }
  #gone() {
    const total = this.#total, [a, b] = this.#use, share = (frames: number) => frames / total * 100, off = html`<u style="left:0;width:${share(a)}%"></u><u style="right:0;width:${share(total - b)}%"></u>`, seconds = (frames: number) => (frames / this.#fps).toFixed(2);
    const grip = (end: 0 | 1, at: number) => html`<button type="button" class="grip ${end ? '' : 'in'}" role="slider" style="left:${share(at)}%" aria-label=${say(end ? 'useTo' : 'useFrom')} aria-valuemin="0" aria-valuemax=${total} aria-valuenow=${at} aria-valuetext=${say('seconds', { n: seconds(at) })} title=${say(end ? 'useTo' : 'useFrom')} @pointerdown=${(event: PointerEvent) => this.#grip(event, end)} @keydown=${(event: KeyboardEvent) => this.#gripKeys(event, end)}></button>`;
    if (this.#heard) {
      const kind = kindOf(this.card), song = kind === 'song' && Boolean(this.desk.board!.takes?.[this.card.id]?.length), part = (b - a) / this.#fps, [least, most] = REPAINT.seconds, sings = song && this.desk.boards.models.music?.items.some(row => row.recipe === REPAINT.recipe && !row.why);
      return html`<div class="line heard" style="--tone:var(--canvas-${kind})"><div class="film" @pointerdown=${this.#go}><awiw-canvas-wave .shown=${this.#made} .count=${240}></awiw-canvas-wave>${off}<b class="head"></b></div>${grip(0, a)}${grip(1, b)}</div>
        <div class="say"><button type="button" class="play" @click=${this.play}></button><span class="now"></span>${b - a < total ? html`<span>${say('used')} <b>${spell(Math.round(part * 10) / 10)}</b></span><button type="button" @click=${() => this.#save([0, total])}>${say('useAll')}</button>${sings && part >= least && part <= most ? html`<button type="button" title=${say('singPartHint')} @click=${() => emit(this, 'sing', { from: a / this.#fps, to: b / this.#fps })}>${say('singPart')}</button>` : ''}` : sings && total / this.#fps < SONG_MODELS.all[REPAINT.recipe].seconds[1] - REPAINT.more ? html`<button type="button" title=${say('singMoreHint')} @click=${() => emit(this, 'sing', { more: REPAINT.more })}>${say('singMore')}</button>` : ''}
          ${this.desk.board!.takes?.[this.card.id]?.length ? html`<button type="button" @click=${() => emit(this, 'little')}>${say('do.again')}</button>` : ''}</div>`;
    }
    return html`<div class="line"><div class="film" style=${this.film ? `background-image:url(${this.film.strip})` : ''} @pointerdown=${this.#go}>${off}<b class="head"></b></div>${grip(0, a)}${grip(1, b)}</div>
      ${this.own ? html`<div class="sound" style="--tone:var(--canvas-soft)"><div><awiw-canvas-wave .shown=${this.#made} .count=${360}></awiw-canvas-wave></div>${off}</div>` : ''}
      <div class="say"><button type="button" class="play" @click=${this.play}></button><span class="now"></span><span>${say('used')} <b>${say('seconds', { n: seconds(b - a) })}</b> <span class="range">(${seconds(a)}~${seconds(b)})</span></span>${b - a < total ? html`<button type="button" @click=${() => this.#save([0, total])}>${say('useAll')}</button>` : ''}<button type="button" title=${say('frameHint')} @click=${() => this.dispatchEvent(new Event('out'))}>${say('frameOut')}</button></div>`;
  }
  #coming() {
    const { desk, card, take } = this, rows = materials(desk.board!, card), settings = take?.settings || card.settings || {}, follow = VIDEO_MAKERS[(take ? take.maker : makerOf(desk, card)) as 'scail-2']?.follow, busy = desk.view.working(card), still = Boolean(busy || take);
    if (kindOf(card) === 'voice') return html`<div class="say"><span>${say('saidLong')}</span></div>`;
    if (follow) return html`<div class="line"><div class="all"></div></div><div class="say"><span>${say('followsLong')}</span></div>`;
    const most = this.#most(), long = this.held?.seconds ?? (take ? take.seconds && this.#heard ? Math.round(take.seconds) : settings.seconds! : this.#fit(settings.seconds || 6)), every = EVERY(most), share = (seconds: number) => seconds / most * 100, songAt = this.held?.songAt ?? settings.songAt ?? 0;
    const picture = (...roles: string[]) => { const from = rows.find(row => roles.includes(row.role))?.card, shown = from && desk.media(from); return shown?.thumb || shown?.url; }, first = picture('start', 'from'), last = picture('end'), song = rows.some(row => row.role === 'song'), ends = kindOf(card) === 'song' && (SONG_MODELS.all[settings.recipeId as 'yue2'] as { ends?: boolean })?.ends;
    return html`<div class="line"><div class="all">${Array.from({ length: Math.floor((most - .5) / every) }, (_, at) => (at + 1) * every).map(at => html`<i style="left:${share(at)}%">${Math.abs(at - long) < every * .14 ? '' : most > 60 ? clock(at) : at}</i>`)}</div>
        <div class="film plan" style="width:${share(long)}%">${first ? html`<img src=${first} alt=${say('role.start')} title=${say('role.start')}>` : ''}${last ? html`<img class="end" src=${last} alt=${say('role.end')} title=${say('role.end')}>` : ''}</div>
        ${still ? '' : html`<button type="button" class="grip" role="slider" style="left:${share(long)}%" aria-label=${say('long')} aria-valuemin="0" aria-valuemax=${most} aria-valuenow=${long} title=${say('longHint')} @pointerdown=${this.#long} @keydown=${this.#longKeys}></button>`}</div>
      ${song ? html`<div class="sound ${still ? '' : 'move'}" tabindex=${still ? -1 : 0} role="slider" aria-label=${say('songHint')} aria-valuenow=${songAt} style="--tone:var(--canvas-song);width:${share(long)}%" title=${still ? '' : say('songHint')} @pointerdown=${still ? null : this.#slide} @keydown=${still ? null : this.#slideKeys}>${this.song ? html`<div style="width:${this.song.seconds / long * 100}%;transform:translateX(${-songAt / this.song.seconds * 100}%)"><awiw-canvas-wave .shown=${desk.media(rows.find(row => row.role === 'song')!.card)} .count=${Math.round(this.song.seconds * 6)}></awiw-canvas-wave></div>` : ''}</div>` : ''}
      <div class="say"><span>${say(ends ? 'longMost' : 'long')} <b>${spell(long)}</b> · ${say('upTo', { n: spell(Math.floor(most)) })}${ends ? ' · ' + say('longEnds') : ''}</span>${song && this.song ? html`<span>${say('songFrom', { a: clock(songAt), b: clock(Math.min(this.song.seconds, songAt + long)) })}</span>` : ''}${this.planning ? html`<button type="button" @click=${() => emit(this, 'planned')}>${say('longDone')}</button>` : ''}</div>`;
  }
}
customElements.define('awiw-canvas-time-line', CanvasTimeLine);
declare global { interface HTMLElementTagNameMap { 'awiw-canvas-time-line': CanvasTimeLine } }
