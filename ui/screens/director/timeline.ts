// The film's timeline, worked in while it is made: a panel at the bottom of the canvas (closed, a small tab that says what is in it).
// The cuts lie on one clock, each at the length the film uses of it, or dashed at its planned length until its video is made. Under
// them lies the sound: what is said, the air of the scenes, the music, and how loud music and air are. What is missing is made from
// here. The sound is kept on the joining card, where joining reads it.
import { html, svg } from 'lit';
import type { PropertyValues } from 'lit';
import type { Card, JoinSound } from '../../data/director-types.ts';
import { base } from '../../parts/base.ts';
import { readUiScale } from '../../../shared/ui-rect.js';
import { ICON } from './icons.ts';
import { BottomPanel, deskStyles } from './part.ts';
import { clock } from './rules.ts';
import { fades, FilmClock, LEAST, LEVELS, short, speaks, tenth } from './sound-rules.ts';
import type { Row, Stretch } from './sound-rules.ts';
import { hold } from './surface.ts';
import { timelineStyles } from './timeline-styles.ts';
import { tr } from './words.ts';

const HEIGHT_KEY = 'awiw.canvas.timelineHeight', LANES_KEY = 'awiw.canvas.timelineLanes', FOLDED = 262, OPENED = 380;
/** The labels, the gutters and the scroll bar beside the clock. */
const BESIDE = 130;
/** A cut's sound runs over its edge for this long, when its video has at least OVER left there. */
const SEAM = .5, OVER = .3;
const CURVE = 34, POINTS = 240, SILENT = -40;
const RANGE: Record<string, [number, number]> = { talk: [-12, 6], amb: [-36, -4], music: [-36, -4], duck: [0, 16] };
type Edge = 'l' | 'r' | 'm';
type Drag = { x: number; moved: boolean } & (
  | { kind: 'grip'; y: number; height: number }
  | { kind: 'cut'; row: Row; end: boolean; now?: number }
  | { kind: 'music'; edge: Edge; span: Stretch }
  | { kind: 'bed'; index: number; edge: Edge; span: Stretch & { first: number; last: number } });
/** The same sound whatever order its fields were written in. */
const sorted = (value: unknown) => JSON.stringify(value ?? null, (_key, item) => item && typeof item === 'object' && !Array.isArray(item) ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a.localeCompare(b))) : item);

class CanvasTimeline extends BottomPanel {
  static styles = [base, deskStyles, BottomPanel.panel, timelineStyles];
  #height = FOLDED;
  #lanes = false;
  #levels = false;
  /** Pixels a second; 0 fits the film to the panel. */
  #pps = 0;
  /** What the line above the clock tells of: a cut, the music, or one of the beds. */
  #cut = '';
  #sound: 'music' | number | null = null;
  #drag: Drag | null = null;
  #playing: { index: number; since: number; frame: number } | null = null;
  #clock!: FilmClock;
  #join: Card | null = null;
  constructor() {
    super();
    this.addEventListener('pointermove', this.#move); this.addEventListener('pointerup', this.#up); this.addEventListener('pointercancel', this.#up);
  }
  connectedCallback() {
    super.connectedCallback();
    try { const { storage } = this.desk, kept = Number(storage?.getItem(HEIGHT_KEY)); if (kept >= 200 && kept <= 900) this.#height = kept; this.#lanes = storage?.getItem(LANES_KEY) === '1'; } catch { /* the usual size */ }
  }
  disconnectedCallback() { super.disconnectedCallback(); this.#stop(); }
  #keep() { try { this.desk.storage?.setItem(HEIGHT_KEY, String(this.#height)); this.desk.storage?.setItem(LANES_KEY, this.#lanes ? '1' : '0'); } catch { /* for now */ } }

  get #plan() { const sound = this.#join?.sound || {}; return { ...sound, levels: { ...LEVELS, ...sound.levels } }; }
  get #scale() { return this.#pps || (this.#clock.total ? Math.max(6, Math.max(320, (this.clientWidth || this.desk.surface.width) - BESIDE) / this.#clock.total) : 20); }
  protected willUpdate() {
    const { desk } = this, drag = this.#drag;
    this.#join = desk.board ? desk.view.soundJoin() : null;
    if (desk.board) this.#clock = new FilmClock(desk, this.#join, drag?.kind === 'cut' && drag.now !== undefined ? { id: drag.row.id, seconds: drag.now } : undefined);
    this.hidden = !desk.board || !this.#clock.rows.length;
    this.toggleAttribute('tab', !desk.soundOpen);
    this.style.height = desk.soundOpen ? this.#height + 'px' : '';
    if (this.hidden || !desk.soundOpen) this.#stop();
  }
  protected updated(changed: PropertyValues) { super.updated(changed); this.#cue(); }

  // --- changing the sound --------------------------------------------------
  #save(sound: JoinSound) { const join = this.#join; if (join) this.desk.edit(() => { join.sound = sound; }); }
  #without(key: 'music' | 'duck') { const sound = { ...this.#plan }; delete sound[key]; return sound; }
  #nextSeam(index: number) {
    const { rows } = this.#clock, row = rows[index], seams = { ...this.#plan.seams }, order = ['', ...(row.before >= OVER ? ['j'] : []), ...(rows[index - 1].after >= OVER ? ['l'] : [])], next = order[(order.indexOf(seams[row.id] || '') + 1) % order.length];
    if (next) seams[row.id] = next as 'j' | 'l'; else delete seams[row.id];
    this.#save({ ...this.#plan, seams });
  }
  #layMusic(song: Card) {
    const { rows } = this.#clock, own = this.#clock.named(song.cuts);
    this.#sound = 'music'; this.#save({ ...this.#plan, music: { cardId: song.id, from: own?.first || rows[0].id, fromAt: 0, to: own?.last || rows.at(-1)!.id, fadeIn: 2, fadeOut: 3, start: 0 } });
  }
  #ask(words: string, ids?: string[]) { this.desk.go(this.desk.talk.ask(words, ids)); }
  #show(id: string) { this.desk.fit([id]); }

  // --- the hands -----------------------------------------------------------
  #take(event: PointerEvent, drag: Drag) { if (event.button) return; event.preventDefault(); this.setPointerCapture(event.pointerId); this.#drag = drag; this.requestUpdate(); }
  #grab(event: PointerEvent, what: 'music' | number) {
    const music = what === 'music', span = music ? this.#clock.musicSpan(this.#plan.music) : this.#clock.bedSpan(this.#plan.beds![what]), edge = ((event.composedPath()[0] as HTMLElement).dataset.edge || 'm') as Edge;
    if (!span) return;
    this.#sound = what; this.#cut = '';
    this.#take(event, { x: event.clientX, moved: false, edge, span, ...(music ? { kind: 'music' } : { kind: 'bed', index: what }) } as Drag);
  }
  #move = (event: PointerEvent) => {
    const drag = this.#drag, scale = readUiScale(window);
    if (!drag) return;
    if (drag.kind === 'grip') { this.#height = hold(drag.height + (drag.y - event.clientY) / scale, 150, Math.round(innerHeight / scale * .8)); return this.requestUpdate(); }
    if (!drag.moved) {
      if (Math.abs(event.clientX - drag.x) <= 3) return;
      drag.moved = true;
      if (drag.kind !== 'cut' || drag.end) this.desk.boards.checkpoint();
    }
    const shift = (event.clientX - drag.x) / scale / this.#scale;
    if (drag.kind === 'cut') { if (drag.end) drag.now = hold(tenth(drag.row.seconds + shift), LEAST, drag.row.seconds + drag.row.after); }
    else if (drag.kind === 'music') this.#moveMusic(drag, shift); else this.#moveBed(drag, shift);
    this.requestUpdate();
  };
  /** Moved or stretched, to a cut's edge when near one. */
  #moveMusic({ edge, span }: { edge: Edge; span: Stretch }, shift: number) {
    const film = this.#clock, length = span.to - span.from;
    let { from, to } = span;
    if (edge === 'l') from = hold(from + shift, 0, to - 2); else if (edge === 'r') to = hold(to + shift, from + 2, film.total); else { from = hold(from + shift, 0, film.total - length); to = from + length; }
    const first = film.place(from), last = film.place(to - .001), end = film.row(last.id)!, music = { ...this.#plan.music!, from: first.id, fromAt: first.into, to: last.id };
    if (Math.abs(to - end.at - end.seconds) <= .4) delete music.toAt; else music.toAt = tenth(to - end.at);
    this.#join!.sound = { ...this.#plan, music };
  }
  /** From cut to cut. */
  #moveBed({ index, edge, span }: { index: number; edge: Edge; span: Stretch & { first: number; last: number } }, shift: number) {
    const { rows } = this.#clock, near = (seconds: number, of: (row: Row) => number) => rows.reduce((best, row, at) => Math.abs(of(row) - seconds) < Math.abs(of(rows[best]) - seconds) ? at : best, 0);
    let { first, last } = span;
    if (edge === 'l') first = Math.min(last, near(span.from + shift, row => row.at)); else if (edge === 'r') last = Math.max(first, near(span.to + shift, row => row.at + row.seconds));
    else { const wide = last - first; first = hold(near(span.from + shift, row => row.at), 0, rows.length - 1 - wide); last = first + wide; }
    this.#join!.sound = { ...this.#plan, beds: this.#plan.beds!.map((bed, at) => at === index ? { ...bed, from: rows[first].id, to: rows[last].id } : bed) };
  }
  #up = () => {
    const drag = this.#drag, { desk } = this;
    this.#drag = null;
    if (!drag) return;
    if (drag.kind === 'grip') this.#keep();
    else if (drag.kind === 'cut') {
      if (drag.moved && drag.now !== undefined) { drag.row.card.keep = drag.now; desk.boards.touch(); }
      else { this.#cut = this.#cut === drag.row.id && !drag.moved ? '' : drag.row.id; this.#sound = null; }
    } else if (drag.moved) desk.boards.touch();
    desk.paint();
  };

  // --- playing -------------------------------------------------------------
  /**
   * The made cuts one after another as the film uses them, without joining; one not made yet shows its picture for its planned
   * length. Seen in a small window above the panel.
   */
  #play(index = 0) { this.#playing = { index, since: 0, frame: 0 }; this.#cut = this.#clock.rows[index].id; this.#sound = null; this.requestUpdate(); }
  #stop() { const playing = this.#playing; if (!playing) return; cancelAnimationFrame(playing.frame); this.#playing = null; this.style.removeProperty('--now'); this.#say(0); this.requestUpdate(); }
  #say(now: number) { const time = this.renderRoot.querySelector('.time'); if (time) time.textContent = `${clock(now)} / ${clock(this.#clock.total)}`; }
  #cued = '';
  /** Puts the cut whose turn it is in the window, once drawn. */
  #cue() {
    const playing = this.#playing, row = playing && this.#clock.rows[playing.index];
    if (!playing || !row) { this.#cued = ''; return; }
    if (this.#cued === row.id) return;
    this.#cued = row.id; playing.since = performance.now();
    const video = this.renderRoot.querySelector<HTMLVideoElement>('.preview video');
    if (row.made && video) { video.src = this.desk.media(row.card)!.url; video.currentTime = row.before; void video.play().catch(() => {}); }
    cancelAnimationFrame(playing.frame); playing.frame = requestAnimationFrame(this.#tick);
  }
  #tick = () => {
    const playing = this.#playing, row = playing && this.#clock.rows[playing.index], video = this.renderRoot.querySelector<HTMLVideoElement>('.preview video');
    if (!playing || !row) return this.#stop();
    const into = row.made && video ? Math.max(0, video.currentTime - row.before) : (performance.now() - playing.since) / 1000, now = row.at + into;
    this.style.setProperty('--now', (now * this.#scale).toFixed(1) + 'px');
    this.#say(now);
    if (into < row.seconds - .03 && !(row.made && video?.ended)) { playing.frame = requestAnimationFrame(this.#tick); return; }
    if (playing.index + 1 < this.#clock.rows.length) this.#play(playing.index + 1); else this.#stop();
  };

  // --- what is drawn -------------------------------------------------------
  #x = (seconds: number) => (seconds * this.#scale).toFixed(1) + 'px';
  #lay = ({ from, to }: Stretch, less = 0) => `left:${this.#x(from)};width:calc(${this.#x(to - from)} - ${less}px)`;
  #picture(card: Card) { const { desk } = this, from = desk.view.inputs(card).find(row => row.kind === 'image' && desk.view.live(row)), shown = from && desk.media(from); return shown ? shown.thumb || shown.url : ''; }
  #cutBlock(row: Row, index: number) {
    const { view } = this.desk, { card } = row, picture = this.#picture(card), [first, ...rest] = (card.title || String(index + 1)).split(' '), press = (end: boolean) => (event: PointerEvent) => { event.stopPropagation(); this.#take(event, { kind: 'cut', row, end, x: event.clientX, moved: false }); };
    return html`<div class="clip ${row.made ? '' : 'plan'} ${this.#cut === row.id ? 'on' : ''} ${view.working(card) ? 'working' : ''}" style=${this.#lay({ from: row.at, to: row.at + row.seconds }, 2)} title=${card.title} @pointerdown=${press(false)}>
      ${picture ? html`<img src=${picture} alt="" draggable="false">` : ''}<span class="cut"><b class=${speaks(card) ? 'says' : ''}>${first}</b> ${rest.join(' ')}</span><small>${row.seconds.toFixed(1)}${tr('soundSec')}</small>
      <span class="dots"><i class=${picture ? 'pictured' : ''}></i><i class=${row.made ? 'filmed' : ''}></i></span>${row.made ? html`<span class="end" @pointerdown=${press(true)}></span>` : ''}</div>`;
  }
  #ruler() { const { total } = this.#clock, step = this.#scale * 5 >= 60 ? 5 : this.#scale * 10 >= 60 ? 10 : 30; return Array.from({ length: Math.floor((total + .01) / step) + 1 }, (_, at) => html`<span class="tick" style="left:${this.#x(at * step)}">${clock(at * step)}</span>`); }
  #seams() {
    const { rows } = this.#clock, { seams = {} } = this.#plan;
    return rows.slice(1).map((row, at) => {
      const early = row.made && row.before >= OVER, late = rows[at].made && rows[at].after >= OVER, way = seams[row.id] || '', off = !early && !late;
      return html`<button type="button" class="seam ${way}" style="left:${this.#x(row.at)}" ?disabled=${off || !this.#join} title=${off ? tr('soundSeamNone') : tr('soundSeamHint', { j: early ? row.before.toFixed(1) : '0', l: late ? rows[at].after.toFixed(1) : '0' })} @click=${() => this.#nextSeam(at + 1)}>${way.toUpperCase() || '·'}</button>`;
    });
  }
  #talk() {
    const { rows } = this.#clock, { seams = {} } = this.#plan, over = (from: number, seconds: number) => html`<span class="over" style=${this.#lay({ from, to: from + seconds })}></span>`;
    return rows.map((row, at) => {
      const { card } = row, says = speaks(card), before = Math.min(SEAM, row.before);
      return html`<span class="block ${says ? 'talk' : 'act'} ${card.mute ? 'mute' : ''}" style=${this.#lay({ from: row.at, to: row.at + row.seconds }, 1)}>${tr(card.mute ? 'soundMuted' : says ? 'soundTalk' : 'soundAction')}</span>
        ${seams[row.id] === 'j' ? over(row.at - before, before) : ''}${seams[rows[at + 1]?.id] === 'l' ? over(row.at + row.seconds, Math.min(SEAM, row.after)) : ''}`;
    });
  }
  /** Something missing, a press away: the card that waits is made, or the AI is asked for one. */
  #missing(span: Stretch, words: string, act: () => void, card?: Card) {
    const busy = this.desk.view.working(card);
    return html`<button type="button" class="missing ${busy ? 'busy' : ''}" style=${this.#lay(span)} ?disabled=${busy} @click=${act}>${busy ? tr('timelineMaking') : words}</button>`;
  }
  #making(span: Stretch, card: Card, words: string) { return this.#missing(span, words, () => this.desk.go(this.desk.make(card)), card); }
  get #whole(): Stretch { return { from: 0, to: this.#clock.total }; }
  #handles() { return html`<i class="handle" data-edge="l"></i><i class="handle right" data-edge="r"></i>`; }
  #air(cards: Card[]) {
    const { desk } = this, { view } = desk, film = this.#clock, { beds = [] } = this.#plan;
    if (!cards.length && !beds.length) return this.#missing(this.#whole, tr('timelineAskAir'), () => this.#ask(tr('timelineAskAirText')));
    return html`${beds.map((bed, index) => {
      const span = film.bedSpan(bed), card = view.card(bed.cardId), name = bed.name || card?.title || '';
      if (!span || !card) return '';
      return desk.media(card) ? html`<span class="block air ${this.#sound === index ? 'on' : ''}" style=${this.#lay(span)} @pointerdown=${(event: PointerEvent) => this.#grab(event, index)}>${name || tr('soundAmb')}${this.#handles()}</span>` : this.#making(span, card, tr('timelineMakeAir', { name }));
    })}${cards.filter(card => !beds.some(bed => bed.cardId === card.id)).map(card => { const span = film.named(card.cuts); return span ? this.#making(span, card, tr('timelineMakeAir', { name: card.title.replace(/^[^·]*·\s*/, '') })) : ''; })}`;
  }
  #song(cards: Card[]) { const { music } = this.#plan; return music ? this.desk.view.card(music.cardId) : cards.find(card => card.cuts) || cards[0]; }
  #musicBlock(song?: Card) {
    const { desk } = this, film = this.#clock, { music } = this.#plan, laid = film.musicSpan(music), span = laid || film.named(song?.cuts) || this.#whole;
    if (!song) return this.#missing(this.#whole, tr('timelineAskMusic'), () => this.#ask(tr('timelineAskMusicText')));
    if (!desk.media(song)) return this.#making(span, song, tr('timelineMakeMusic', { name: song.title }));
    if (!music || !laid) return this.#join ? this.#missing(span, tr('timelineLayMusic', { name: song.title }), () => this.#layMusic(song)) : '';
    const { rise, fall } = fades(music, laid), part = (seconds: number) => (seconds / (laid.to - laid.from) * 100).toFixed(1) + '%';
    return html`<span class="block music ${this.#sound === 'music' ? 'on' : ''}" style="${this.#lay(laid)};--rise:${part(rise)};--fall:${part(fall)}" @pointerdown=${(event: PointerEvent) => this.#grab(event, 'music')}>
      ${tr('soundMusicSpan', { name: song.title || tr('soundMusic'), from: short(desk.view.card(music.from)), to: short(desk.view.card(music.to)), fi: rise.toFixed(1), fo: fall.toFixed(1) })}${this.#handles()}</span>`;
  }
  /** How loud the music and the air are as the film goes. */
  #curve(song?: Card) {
    const film = this.#clock, { music, beds = [], levels, duck } = this.#plan, laid = song && this.desk.media(song) ? film.musicSpan(music) : null, spans = beds.map(bed => film.bedSpan(bed)), high = (db: number) => (3 + Math.min(-SILENT, -db) / -SILENT * (CURVE - 6)).toFixed(1);
    const { rise, fall } = laid ? fades(music!, laid) : { rise: 0, fall: 0 }, wide = Math.max(1, Math.round(film.total * this.#scale)), lines = { air: '', song: '' };
    for (let at = 0; at <= POINTS; at++) {
      const t = film.total * at / POINTS, down = duck === false ? 0 : film.lowered(t), x = (at / POINTS * wide).toFixed(1);
      let loud = SILENT;
      if (laid && t >= laid.from && t <= laid.to) loud = levels.music - down * levels.duck - (rise && t < laid.from + rise ? 26 * (1 - (t - laid.from) / rise) : 0) - (fall && t > laid.to - fall ? 26 * (1 - (laid.to - t) / fall) : 0);
      lines.song += `${x},${high(loud)} `; lines.air += `${x},${high(spans.some(span => span && t >= span.from && t <= span.to) ? levels.amb - down * levels.duck * .6 : SILENT)} `;
    }
    return html`<svg viewBox="0 0 ${wide} ${CURVE}" preserveAspectRatio="none" aria-hidden="true">${svg`<polyline class="airline" points=${lines.air}/><polyline class="songline" points=${lines.song}/>`}</svg>`;
  }
  /** Folded, the sound is one line: the air and the music as thin bars. */
  #folded() {
    const { desk } = this, film = this.#clock, { music, beds = [] } = this.#plan, bar = (kind: string, span: Stretch | null, id: string) => { const card = desk.view.card(id); return span ? html`<i class="bar ${kind} ${card && desk.media(card) ? '' : 'waits'}" style=${this.#lay(span)}></i>` : ''; };
    return beds.length || music ? html`${beds.map(bed => bar('air', film.bedSpan(bed), bed.cardId))}${music ? bar('music', film.musicSpan(music), music.cardId) : ''}` : html`<span class="hint">${tr('timelineSoundHint')}</span>`;
  }
  /** The picked cut or sound: what it is and what can be done with it, on a line that is always there. */
  #about() {
    const { desk } = this, { music, beds } = this.#plan, bed = typeof this.#sound === 'number' ? beds?.[this.#sound] : null, row = this.#clock.row(this.#cut);
    const go = (id: string) => html`<span class="grow"></span><button type="button" class="btn small" @click=${() => this.#show(id)}>${ICON.go}${tr('soundShowCard')}</button>`, drop = (act: () => void) => html`<button type="button" class="btn small bad" @click=${() => { this.#sound = null; act(); }}>${tr('soundRemove')}</button>`;
    if (music && this.#sound === 'music') {
      const field = (key: 'fadeIn' | 'fadeOut' | 'start', label: string, value: number, max: number) => html`<label>${tr(label)}<input type="number" min="0" max=${max} step="0.5" .value=${String(value)} @change=${(event: Event) => this.#save({ ...this.#plan, music: { ...this.#plan.music!, [key]: Math.max(0, Number((event.target as HTMLInputElement).value) || 0) } })}></label>`;
      return html`<b>${tr('soundMusic')}</b>${field('fadeIn', 'soundFadeIn', music.fadeIn ?? 2, 10)}${field('fadeOut', 'soundFadeOut', music.fadeOut ?? 3, 10)}${field('start', 'soundSongFrom', music.start || 0, 3600)}${go(music.cardId)}${drop(() => this.#save(this.#without('music')))}`;
    }
    if (bed) return html`<b>${bed.name || tr('soundAmb')}</b><span class="soft">${tr('soundBedHint')}</span>${go(bed.cardId)}${drop(() => this.#save({ ...this.#plan, beds: beds!.filter(item => item !== bed) }))}`;
    if (!row) return html`<span class="soft">${tr('timelinePickHint')}</span>`;
    const { card } = row;
    return html`<b>${card.title}</b><span class="soft">${row.made ? tr('timelineUses', { use: row.seconds.toFixed(1), all: (row.before + row.seconds + row.after).toFixed(1) }) : tr('timelinePlanned', { n: row.seconds.toFixed(1) })}</span>${go(row.id)}
      ${row.made && card.keep ? html`<button type="button" class="btn small" @click=${() => desk.edit(() => { delete card.keep; })}>${tr('timelineWhole')}</button>` : ''}<button type="button" class="btn small ask" @click=${() => this.#ask(tr('timelineAskCutText', { name: card.title }), [card.id])}>${ICON.ai}${tr('timelineAskCut')}</button>`;
  }
  #level(key: string) {
    const [min, max] = RANGE[key], { levels } = this.#plan, sign = key === 'duck' ? '-' : '', number = (event: Event) => (event.target as HTMLInputElement).value;
    return html`<label class="level"><span>${tr('soundLevel_' + key)}</span><input type="range" min=${min} max=${max} step="1" .value=${String(levels[key])} @input=${(event: Event) => { (event.target as HTMLElement).nextElementSibling!.textContent = `${sign}${number(event)} dB`; }}
      @change=${(event: Event) => this.#save({ ...this.#plan, levels: { ...levels, [key]: Number(number(event)) } })}><em .textContent=${`${sign}${levels[key]} dB`}></em></label>`;
  }
  #head() {
    const { desk } = this, film = this.#clock, join = this.#join, made = film.rows.filter(row => row.made).length, all = made === film.rows.length, joined = Boolean(join && desk.media(join)), stale = joined && sorted(desk.view.result(join)?.sound) !== sorted(join!.sound), scale = this.#scale;
    const zoom = (by: number) => () => { this.#pps = by && hold(scale * by, 2, 200); this.requestUpdate(); }, flip = (act: () => void) => () => { act(); this.requestUpdate(); }, tool = (icon: unknown, label: string, act: () => void) => html`<button type="button" title=${tr(label)} aria-label=${tr(label)} @click=${act}>${icon}</button>`;
    const lanes = () => { this.#lanes = !this.#lanes; if (this.#lanes) this.#height = Math.max(OPENED, this.#height); else if (this.#height > 300) this.#height = FOLDED; this.#keep(); };
    return html`<header><div class="title"><b>${tr('timelineTitle')}</b><span>${tr('timelineMeta', { cuts: film.rows.length, time: clock(film.total), made })}${film.rows.some(row => row.guess) ? ' · ' + tr('soundGuess') : ''}</span>${stale ? html`<span class="stale">${tr('soundStale')}</span>` : ''}</div><span class="grow"></span>
      <span class="tools"><button type="button" title=${tr('timelinePlayHint')} aria-label=${tr('timelinePlayHint')} ?disabled=${!made} @click=${() => this.#playing ? this.#stop() : this.#play()}>${this.#playing ? ICON.stop : ICON.play}</button></span><span class="time" .textContent=${`0:00 / ${clock(film.total)}`}></span>
      <span class="tools">${tool(ICON.minus, 'zoomOut', zoom(1 / 1.5))}${tool(ICON.fit, 'soundFit', zoom(0))}${tool(ICON.plus, 'zoomIn', zoom(1.5))}</span>
      <span class="tools"><button type="button" class=${this.#lanes ? 'on' : ''} aria-pressed=${this.#lanes} @click=${flip(lanes)}>${ICON.lanes}${tr('timelineLanes')}</button><button type="button" class=${this.#levels ? 'on' : ''} aria-pressed=${this.#levels} ?disabled=${!join} @click=${flip(() => { this.#levels = !this.#levels; })}>${ICON.levels}${tr('timelineLevels')}</button></span>
      ${join ? html`<span class="tools"><button type="button" class=${all && (stale || !joined) ? 'lead' : ''} ?disabled=${!all} title=${all ? '' : tr('timelineJoinWait', { n: film.rows.length - made })} @click=${() => desk.go(desk.make(join))}>${ICON.join}${tr(joined ? 'soundRejoin' : 'soundJoin')}</button></span>` : ''}
      <span class="tools">${tool(ICON.fold, 'timelineFold', () => { desk.soundOpen = false; desk.paint(); })}</span>
      ${this.#levels && join ? html`<div class="levels">${Object.keys(RANGE).map(key => this.#level(key))}<button type="button" class="btn small ${this.#plan.duck === false ? '' : 'on'}" @click=${() => this.#save(this.#plan.duck === false ? this.#without('duck') : { ...this.#plan, duck: false })}>${tr(this.#plan.duck === false ? 'soundDuckOff' : 'soundDuckOn')}</button></div>` : ''}</header>`;
  }
  #preview() {
    const row = this.#playing && this.#clock.rows[this.#playing.index];
    if (!row) return '';
    const picture = row.made ? '' : this.#picture(row.card);
    return html`<div class="preview">${row.made ? html`<video playsinline></video>` : picture ? html`<img src=${picture} alt="">` : ''}<span>${row.card.title}</span></div>`;
  }
  render() {
    const { desk } = this, film = this.#clock;
    if (!desk.board || !film.rows.length) return '';
    if (!desk.soundOpen) return html`<button type="button" class="opener" @click=${() => { this.#sound = null; this.#pps = 0; desk.soundOpen = true; desk.paint(); }}>${ICON.film}<b>${tr('timelineTab')}</b><i></i><span>${tr('timelineTabCuts', { n: film.rows.length })}${film.total ? ' · ' + clock(film.total) : ''}</span></button>`;
    const { nodes } = desk.board, live = (card: Card) => desk.view.live(card), airs = nodes.filter(card => card.kind === 'video' && card.ambience && live(card)), songs = nodes.filter(card => card.kind === 'audio' && card.mode === 'music' && live(card)), song = this.#song(songs);
    const wait = airs.filter(card => !desk.media(card)).length + (airs.length ? 0 : 1) + (song && desk.media(song) ? 0 : 1);
    const lane = (kind: string, label: unknown, body: unknown) => html`<div class="label">${label}</div><div class="lane ${kind}" style="width:${this.#x(film.total)}">${body}${this.#playing && kind !== 'ruler' ? html`<i class="now"></i>` : ''}</div>`;
    return html`<div class="grip" title=${tr('soundResize')} @pointerdown=${(event: PointerEvent) => this.#take(event, { kind: 'grip', x: 0, y: event.clientY, height: this.#height, moved: false })}></div>${this.#head()}
      <div class="about">${this.#about()}</div>
      <div class="body"><div class="lanes">${lane('ruler', '', this.#ruler())}${lane('cuts', tr('soundCuts'), film.rows.map((row, index) => this.#cutBlock(row, index)))}
        ${this.#lanes ? html`${lane('seams', 'J / L', this.#seams())}${lane('', tr('soundTalkLane'), this.#talk())}${lane('', tr('soundAmbLane'), this.#air(airs))}${lane('', tr('soundMusicLane'), this.#musicBlock(song))}${lane('curve', tr('soundCurveLane'), this.#curve(song))}`
          : lane('folded', html`${tr('timelineSound')}${wait ? html`<em>${wait}</em>` : ''}`, this.#folded())}</div></div>${this.#preview()}`;
  }
}
customElements.define('awiw-canvas-timeline', CanvasTimeline);
