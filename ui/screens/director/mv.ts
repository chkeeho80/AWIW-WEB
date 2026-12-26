// A music video as its cuts lying on the song: a frame is as wide as its stretch of the song is long, the wave runs under the frames,
// the words stand where they are sung, and what the cuts are made of hangs below. Once made, the frames hold their pictures.
import { css, html, nothing } from 'lit';
import { repeat } from 'lit/directives/repeat.js';
import type { Card, Short, ShortCut, ShortMaterial, Song } from '../../data/director-types.ts';
import { base } from '../../parts/base.ts';
import { readUiScale } from '../../../shared/ui-rect.js';
import { usedMaterials } from '../../../shared/canvas-short.js';
import { PART, WHOLE_FROM, beatsOf, freeNear, freePoints, lineAt, linesIn, moveEnd, partCut, timed, withoutCut } from '../../../shared/canvas-mv.js';
import '../../parts/word-menu/word-menu.ts';
import { LEFT, SORTS, TONE, WIDE, clock, drawWave, howLong, loudIn, loudOf, materialSpots, pageOf, partName, sortOf, sung } from './mv-rules.ts';
import type { Sort } from './mv-rules.ts';
import { deskStyles } from './part.ts';
import { soundOf } from './reel.ts';
import type { Heard } from './reel.ts';
import { PlanPart } from './short-plan.ts';
import { words } from './short.ts';
import { weight } from './short-rules.ts';
import { shortStyles } from './short-styles.ts';
import './since.ts';

type Timed = { cut: ShortCut; from: number; to: number };
type Span = { from: number; to: number };
const STRIP = 176, STRIP_HIGH = 52, CUTS = 290, CUT_HIGH = 316, RIVER = 608, RIVER_HIGH = 96, LYRICS = 710, FOOT = 652, MATERIALS = 838, MATERIAL_HIGH = 104, ARRIVE = 1700, LETTER = 21;

export class CanvasMv extends PlanPart {
  static properties = { seen: { state: true }, now: { state: true } };
  /** Of a whole song: the second its cuts are seen from. */
  declare seen: number;
  /** The cut the song is at while it is heard. */
  declare now: string;
  static styles = [base, deskStyles, shortStyles, css`
    :host { position: absolute; z-index: var(--layer-canvas-tool); inset: 0; overflow: hidden; background: radial-gradient(60% 46% at 50% 64%, color-mix(in srgb, var(--canvas-sing) 6%, transparent), transparent 75%), var(--canvas-ground); user-select: none; }
    canvas { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
    .head { width: calc(var(--short) * 1080); } .sum, .how { text-align: right; }
    .how { position: absolute; display: flex; gap: calc(var(--short) * 26); }
    .how button { position: relative; padding: 0; border: 0; background: none; color: var(--canvas-soft); font-size: var(--font-size-short-lead); cursor: pointer; transition: color .25s; } .how button:is(:hover, [aria-pressed=true]) { color: var(--canvas-ink); }
    .how [aria-pressed=true]::after { content: ''; position: absolute; inset: auto 0 -6px; height: 2px; border-radius: var(--radius-pill); background: var(--canvas-sing); }
    .strip { position: absolute; } .strip.whole { cursor: grab; touch-action: none; } .strip.whole:active { cursor: grabbing; }
    .lens { position: absolute; top: calc(var(--short) * -7); height: calc(100% + var(--short) * 14); border-radius: var(--radius-short-small); background: color-mix(in srgb, var(--canvas-sing) 6%, transparent); box-shadow: var(--shadow-mv-lens); transition: left .5s var(--ease-short), width .7s var(--ease-short); } .sliding .lens { transition: none; }
    .part { position: absolute; top: calc(100% + var(--short) * 10); color: var(--canvas-soft); font-size: var(--font-size-short-text); white-space: nowrap; transition: color .3s; } .part.in { color: var(--canvas-ink); }
    .run { position: absolute; overflow: clip visible; overflow-clip-margin: 0; }
    .cut { transition: left .5s var(--ease-short), width .5s var(--ease-short), opacity .4s; cursor: default; } .sliding .cut, .sliding .lyric { transition: none; }
    .pane { inset: 0 3px; background: linear-gradient(0deg, color-mix(in srgb, var(--c) 26%, var(--canvas-card)), var(--canvas-card) 46%); }
    .cut:is(:hover, .now, .lit) .pane { color: var(--c); box-shadow: var(--shadow-short-lit); } .cut .what { color: var(--canvas-ink); }
    .arriving .pane { animation-name: rise; } .arriving :is(.what, .kind) { animation: arrive .7s var(--ease-short) both; animation-delay: calc(var(--i) * 70ms + .5s); }
    .pane img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; animation: fill 1.6s var(--ease-short) both; }
    .made { cursor: pointer; } .made .pane::before { content: ''; position: absolute; z-index: var(--layer-canvas-1); inset: 0; background: linear-gradient(color-mix(in srgb, var(--canvas-black) 48%, transparent), transparent 26%); }
    .kind { position: absolute; z-index: var(--layer-canvas-2); left: calc(var(--short) * 20); top: calc(var(--short) * 13); max-width: calc(100% - var(--short) * 26); overflow: hidden; color: var(--c); --color-ink: var(--c); font-size: var(--font-size-short-lead); font-weight: var(--weight-bold); white-space: nowrap; }
    .what { position: absolute; inset: calc(var(--short) * 60) calc(var(--short) * 16) calc(var(--short) * 20) calc(var(--short) * 18); overflow: hidden auto; scrollbar-width: none; text-wrap: pretty; }
    .note { position: absolute; z-index: var(--layer-canvas-1); inset: auto 0 0; padding: calc(var(--short) * 30) calc(var(--short) * 16) calc(var(--short) * 14); background: linear-gradient(transparent, color-mix(in srgb, var(--canvas-black) 78%, transparent) 40%); color: var(--canvas-warm); font-size: var(--font-size-short-small); line-height: 1.4; word-break: keep-all; }
    .beats { position: absolute; inset: auto 0 0; height: calc(var(--short) * 112); pointer-events: none; } .beats i { position: absolute; bottom: 0; width: max(1.5px, calc(var(--short) * 3)); height: 70%; border-radius: var(--radius-pill); background: linear-gradient(0deg, var(--c), transparent); opacity: .65; } .beats i.bar { height: 100%; opacity: 1; }
    .cut .grip::after { height: calc(var(--short) * 118); } .pulling .grip.cutin::after { background: var(--canvas-bad); box-shadow: var(--shadow-mv-wrong); }
    .river { position: absolute; cursor: pointer; }
    .lyric { position: absolute; display: -webkit-box; overflow: hidden; -webkit-box-orient: vertical; -webkit-line-clamp: 2; color: color-mix(in srgb, var(--canvas-sing) 78%, var(--canvas-white)); font-size: var(--font-size-short-lyric); font-weight: var(--weight-bold); letter-spacing: -.02em; line-height: 1.2; word-break: keep-all; -webkit-text-stroke: calc(var(--short) * 9) var(--canvas-ground); paint-order: stroke fill; transition: left .5s var(--ease-short), color .2s; }
    .untimed { position: absolute; color: var(--canvas-soft); font-size: var(--font-size-short-lyric); } .lyric.tight { font-size: var(--font-size-short-lyric-tight); } .lyric span { opacity: .78; transition: opacity .15s, text-shadow .3s; } .lyric span.on { opacity: 1; text-shadow: 0 0 22px color-mix(in srgb, var(--canvas-sing) 80%, transparent); } .lyric.cutin { color: var(--canvas-bad); } .lyric.cutin span { opacity: 1; }
    .needle { position: absolute; z-index: var(--layer-canvas-3); width: 2px; background: linear-gradient(transparent, var(--canvas-white) 14% 84%, transparent); box-shadow: var(--shadow-mv-needle); opacity: 0; transition: opacity .3s; pointer-events: none; } :host([heard]) .needle { opacity: 1; }
    .foot { position: absolute; height: 0; pointer-events: none; }
    .wait-text { position: absolute; color: var(--canvas-soft); font-size: var(--font-size-short-title); font-weight: var(--weight-bold); letter-spacing: -.03em; }
    .tell { font-size: var(--font-size-short-small); } .name { top: calc(100% + var(--short) * 7); }
    .material .x { right: 4px; top: 4px; } .material:hover .x { opacity: .8; }
    .add { position: absolute; padding: 0; border: 0; background: none; color: var(--canvas-soft); font-size: var(--font-size-short-lead); white-space: nowrap; cursor: pointer; transition: color .2s; } .add:hover { color: var(--canvas-dance); }
    @keyframes rise { 0% { clip-path: inset(99% 50% 0 round var(--radius-short)); filter: brightness(3); } 40% { clip-path: inset(99% 0 0 round var(--radius-short)); filter: brightness(2.4); } 100% { clip-path: inset(0 round var(--radius-short)); } }
    @keyframes fill { from { opacity: 0; transform: scale(1.07); } }
    :host-context([data-motion=reduced]) * { animation: none; transition: none; }
  `];
  #hold: { id: string; cuts: ShortCut[]; moved: boolean } | null = null;
  #sliding = false;
  #arrive = false;
  #shown = '';
  #heard: Heard | null = null;
  #leaveSong?: () => void;
  constructor() { super(); this.seen = 0; this.now = ''; }
  connectedCallback() {
    super.connectedCallback(); this.#leaveSong = this.desk.songs.follow(() => this.#tick()); const { signal } = this.events!;
    window.addEventListener('pointermove', this.#move, { signal }); window.addEventListener('pointerup', this.#up, { signal }); window.addEventListener('pointercancel', this.#up, { signal });
  }
  disconnectedCallback() { super.disconnectedCallback(); this.#leaveSong?.(); this.#hush(); }
  protected get still() { return super.still || Boolean(this.short?.laid); }
  get #song(): Song | undefined { return this.desk.board!.songs?.[this.short!.song!]; }
  get #songCard(): Card | undefined { return this.desk.view.card(this.short!.song || ''); }
  get #cuts(): Timed[] { const { cuts, span } = this.short!; return span ? timed(cuts, span) : []; }
  /** The seconds of the song the page is wide. */
  get #view(): Span { const { span, whole } = this.short!; if (!span || !whole) return span || { from: 0, to: 1 }; const from = Math.max(span.from, Math.min(this.seen, span.to - PART)); return { from, to: Math.min(span.to, from + PART) }; }

  protected willUpdate() {
    super.willUpdate(); const { short } = this, shown = [short!.song, short!.whole, short!.cuts.length > 0].join();
    if (shown !== this.#shown) { this.#shown = shown; if (short!.cuts.length) { this.#arrive = true; setTimeout(() => { this.#arrive = false; }, ARRIVE); } }
    const media = this.#songCard && this.desk.media(this.#songCard); if (media && !this.#heard) void soundOf(media).then(heard => { this.#heard = heard; this.requestUpdate(); });
  }
  protected updated() { super.updated(); this.#draw(); this.#tick(); }

  // --- hearing it ----------------------------------------------------------
  get playing() { const card = this.#songCard; return Boolean(card && this.desk.songs.playing(card.id)); }
  #hush() { const card = this.#songCard; if (card && this.desk.songs.playing(card.id)) void this.desk.songs.toggle(card); }
  /** Hears the stretch the cuts are for, from where it was left. */
  hear(from?: number) {
    const card = this.#songCard, { span } = this.short!; if (!card || !span) return; if (from === undefined && this.playing) return void this.desk.songs.toggle(card);
    const at = this.desk.songs.time(card.id); void this.desk.songs.play(card, from ?? (at > span.from && at < span.to - .5 ? at : this.#view.from));
  }
  #tick() {
    const card = this.#songCard, { span, whole } = this.short!; if (!card || !span || !this.hasUpdated) return; const { playing } = this, at = this.desk.songs.time(card.id), view = this.#view;
    if (playing && at >= span.to) { this.#hush(); this.desk.songs.seek(card, span.from); return; }
    if (this.hasAttribute('heard') !== playing) { this.toggleAttribute('heard', playing); this.desk.shift(); }
    // (Of a whole song the page turns when the needle comes to its end.)
    if (playing && whole && !this.#sliding && (at > view.to - .2 && view.to < span.to || at < view.from)) this.seen = Math.max(span.from, at - 1);
    const now = playing ? this.#cuts.find(row => at >= row.from && at < row.to)?.cut.id || '' : ''; if (now !== this.now) this.now = now;
    const needle = this.renderRoot.querySelector<HTMLElement>('.needle'), { u, ox } = this.#page; if (needle) needle.style.left = ox + (LEFT + (at - view.from) / (view.to - view.from) * WIDE) * u + 'px';
    this.renderRoot.querySelectorAll<HTMLElement>('.lyric span').forEach(word => word.classList.toggle('on', playing && at >= Number(word.dataset.at)));
  }
  key(event: KeyboardEvent) { const at = event.composedPath()[0]; if (event.key === ' ' && !(at instanceof HTMLElement && (at.isContentEditable || at.matches('button, awiw-word-menu')))) { event.preventDefault(); this.hear(); } else super.key(event); }

  // --- the hands -----------------------------------------------------------
  get #page() { const { surface } = this.desk; return pageOf(surface.width, surface.height); }
  /** The second of the song a press is at, of the stretch the page shows. */
  #second(event: PointerEvent) { const { u, ox } = this.#page, { from, to } = this.#view; return from + ((this.pointOf(event)[0] - ox) / u - LEFT) / WIDE * (to - from); }
  #grab(event: PointerEvent, id: string) { if (event.button || this.still) return; event.preventDefault(); event.stopPropagation(); this.#hold = { id, cuts: this.short!.cuts, moved: false }; }
  #slide(event: PointerEvent) { if (event.button || !this.short!.whole) return; this.#sliding = true; this.#lens(event); }
  #lens(event: PointerEvent) { const { u, ox } = this.#page, { span } = this.short!; this.seen = Math.max(span!.from, Math.min(span!.to - PART, ((this.pointOf(event)[0] - ox) / u - LEFT) / WIDE * this.#song!.seconds - PART / 2)); }
  #move = (event: PointerEvent) => {
    if (this.#sliding) return event.pointerType === 'mouse' && !event.buttons ? this.#up() : this.#lens(event);
    const hold = this.#hold; if (!hold) return; if (event.pointerType === 'mouse' && !event.buttons) return this.#up();
    const at = this.#second(event), beat = (beatsOf(this.#song) as number[]).reduce((best, row) => Math.abs(row - at) < Math.abs(best - at) ? row : best, at + .5), cuts = moveEnd(hold.cuts, hold.id, Math.abs(beat - at) < .5 ? beat : at, this.short!.span!);
    if (!hold.moved) { hold.moved = true; this.keep(); }
    this.short!.cuts = cuts; this.requestUpdate();
  };
  #up = () => {
    if (this.#sliding) { this.#sliding = false; this.requestUpdate(); }
    const hold = this.#hold; if (!hold) return; this.#hold = null; if (!hold.moved) return;
    // (No line is cut through: an end let go inside one goes to the nearest place that leaves it whole.)
    const { short } = this, rows = this.#cuts, at = rows.findIndex(row => row.cut.id === hold.id), [one, next] = [rows[at], rows[at + 1]];
    if (one && next && lineAt(this.#song, one.to)) { const free = freeNear(freePoints(this.#song, short!.span!), one.to, one.from, next.to); short!.cuts = free === undefined ? hold.cuts : moveEnd(short!.cuts, hold.id, free, short!.span!); }
    this.desk.boards.touchPlan(); this.requestUpdate();
  };

  // --- changing the plan ---------------------------------------------------
  #become(id: string, sort: Sort) {
    const dance = this.short!.materials.find(row => row.kind === 'dance'); if (sort === 'dance' && !dance) return this.#bringDance(id);
    this.edit(short => { short.cuts = short.cuts.map(cut => cut.id !== id ? cut : { ...cut, sort, uses: [...cut.uses.filter(use => use !== dance?.id), ...(sort === 'dance' ? [dance!.id] : [])] }); });
  }
  /** The person brings the dance a cut follows. */
  #bringDance(id = '') {
    this.desk.bringOne('video', card => { this.edit(short => { const dance: ShortMaterial = { id: 'dance_' + Date.now().toString(36), kind: 'dance', name: card.title || sung('danceName'), tell: '', card: card.id }; short.materials = [...short.materials, dance]; }); if (id) this.#become(id, 'dance'); });
  }
  #dropDance(id: string) { this.edit(short => { short.materials = short.materials.filter(row => row.id !== id); short.cuts = short.cuts.map(cut => cut.uses.includes(id) ? { ...cut, sort: 'scene', uses: cut.uses.filter(use => use !== id) } : cut); }); }
  #drop(id: string) { const cuts = withoutCut(this.short!.cuts, id); if (cuts) this.edit(short => { short.cuts = cuts; }); }
  #pick(row: Timed, what: string) {
    if (what !== 'part') return this.#become(row.cut.id, what as Sort);
    const cuts = partCut(this.short!.cuts, row.cut.id, this.#song, this.short!.span!, { id: 'c_' + Date.now().toString(36), what: sung('fresh') }); if (cuts) this.edit(short => { short.cuts = cuts; });
  }

  // --- what is drawn -------------------------------------------------------
  /** The song: whole along the top, and under the cuts as each of them has it. */
  #draw() {
    const canvas = this.renderRoot.querySelector<HTMLCanvasElement>('canvas.song'), sharp = Math.min(2, devicePixelRatio * readUiScale(window)), width = Math.round(this.clientWidth * sharp), height = Math.round(this.clientHeight * sharp); if (!canvas || !width || !height) return;
    if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
    const pen = canvas.getContext('2d')!, { u, ox, oy } = this.#page, song = this.#song, own = getComputedStyle(this), tone = (name: string) => own.getPropertyValue(name).trim(); pen.setTransform(sharp, 0, 0, sharp, 0, 0); pen.clearRect(0, 0, width, height);
    const whole = song?.wave ? { wave: song.wave, seconds: song.seconds } : this.#heard && { wave: this.#heard.peaks, seconds: this.#heard.seconds }, x = ox + LEFT * u, w = WIDE * u; if (!whole) return;
    const loud = loudOf(whole), strip: [number, number, number, number] = [x, oy + STRIP * u, w, STRIP_HIGH * u], { span } = this.short!; pen.fillStyle = tone('--canvas-soft'); pen.globalAlpha = .42; drawWave(pen, loud, strip, 0, whole.seconds);
    if (!song || !span) return; pen.globalAlpha = 1; pen.save(); pen.beginPath(); pen.rect(x + span.from / whole.seconds * w, strip[1] - 9 * u, (span.to - span.from) / whole.seconds * w, strip[3] + 18 * u); pen.clip(); pen.fillStyle = tone('--canvas-sing'); drawWave(pen, loud, strip, 0, whole.seconds); pen.restore();
    const view = this.#view, at = (second: number) => x + (second - view.from) / (view.to - view.from) * w, top = oy + RIVER * u, high = RIVER_HIGH * u, rows = this.#cuts;
    if (!rows.length) { pen.globalAlpha = .3; pen.fillStyle = tone('--canvas-sing'); drawWave(pen, loud, [x, top, w, high], view.from, view.to); }
    for (const { cut, from, to } of rows) { const a = Math.max(from, view.from), b = Math.min(to, view.to), sort = sortOf(cut); if (b <= a) continue; pen.globalAlpha = sort === 'scene' ? .42 : .92; pen.fillStyle = tone(TONE[sort]); drawWave(pen, loudIn(song, sort), [at(a), top, at(b) - at(a), high], a, b); }
    pen.fillStyle = tone('--canvas-white'); pen.globalAlpha = this.#hold ? .75 : .28; for (const bar of song.bars || []) if (bar >= view.from && bar <= view.to) pen.fillRect(at(bar), top + 40 * u, 1.5, 16 * u); pen.globalAlpha = 1;
  }
  #cut(row: Timed, no: number) {
    const { cut, from, to } = row, { u } = this.#page, view = this.#view, scale = WIDE * u / (view.to - view.from), short = this.short!, sort = sortOf(cut), over = this.pointed, one = (item: ShortCut) => item.id === cut.id, pulling = this.#hold?.id === cut.id, w = (to - from) * scale;
    const card = short.cards?.[cut.id] ? this.desk.view.card(short.cards[cut.id]) : undefined, shown = card && this.desk.media(card), note = card && short.notes?.[card.id]?.why, busy = this.writing && !short.laid || card && this.desk.view.working(card), known = short.materials.some(item => item.id === over);
    const bars = this.#song!.bars || [], beats = sort === 'dance' && !shown ? (beatsOf(this.#song) as number[]).filter(at => at >= from - .01 && at < to - .05) : [], sings = linesIn(this.#song, from, to).length > 0;
    const options = [...SORTS.map(id => ({ id, label: sung(id), detail: sung(id + 'More'), disabled: id === 'sing' && !sings, note: id === 'sing' && !sings ? sung('singNone') : id === 'dance' && !short.materials.some(item => item.kind === 'dance') ? sung('danceNone') : '' })), { id: 'part', label: sung('part2'), disabled: to - from < 4.2 }];
    return html`<div class="cut ${pulling ? 'pulling' : ''} ${this.now === cut.id ? 'now' : ''} ${known && cut.uses.includes(over) ? 'lit' : ''} ${known && !cut.uses.includes(over) ? 'wait' : ''} ${busy ? 'busy' : ''} ${shown ? 'made' : ''}" aria-label="${no + 1} ${sung(sort)}" style="left:${(from - view.from) * scale}px;width:${w}px;top:0;height:100%;--c:var(${TONE[sort]});--what:var(--font-size-short-${w < 190 * u ? 4 : 5});--i:${no}"
        @pointerenter=${() => { if (!this.#hold) this.pointed = cut.id; }} @pointerleave=${() => { if (!this.#hold) this.pointed = ''; }} @click=${shown ? () => this.desk.open(card.id) : null}>
      <div class="pane">${shown ? html`<img src=${shown.thumb || shown.url} alt=${cut.what} draggable="false">` : html`<div class="beats">${beats.map(at => html`<i class=${bars.some(bar => Math.abs(bar - at) < .03) ? 'bar' : ''} style="left:${(at - from) / (to - from) * 100}%"></i>`)}</div>${this.field('what', cut.what, sung('what'), (now, text) => { now.cuts.find(one)!.what = text; }, cut.id + 'what')}`}${note ? html`<p class="note">${note}</p>` : ''}</div>
      <div class="kind">${this.still ? sung(sort) : html`<awiw-word-menu .value=${sort} .label=${sung(sort)} .options=${options} @awiw-pick=${(event: CustomEvent<{ value: string }>) => this.#pick(row, event.detail.value)}></awiw-word-menu>`}</div>
      ${this.still ? '' : html`${withoutCut(short.cuts, cut.id) ? html`<button type="button" class="x" aria-label=${words('drop')} title=${words('drop')} @click=${() => this.#drop(cut.id)}>×</button>` : ''}${no < short.cuts.length - 1 ? html`<div class="grip ${pulling && lineAt(this.#song, to) ? 'cutin' : ''}" title=${sung('edge')} @pointerdown=${(event: PointerEvent) => this.#grab(event, cut.id)}></div>` : ''}`}</div>`;
  }
  #material(row: ShortMaterial, place: { x: number; w: number }) {
    const { desk } = this, { u, ox, oy } = this.#page, short = this.short!, over = short.cuts.find(cut => cut.id === (this.pointed || this.now)), card = desk.view.card(row.card || short.cards?.[row.id] || ''), shown = card && desk.media(card), one = (item: ShortMaterial) => item.id === row.id;
    return html`<div class="material ${over ? over.uses.includes(row.id) ? 'lit' : 'wait' : ''} ${this.writing && !short.laid || card && desk.view.working(card) ? 'busy' : ''}" data-material=${row.id} style="left:${ox + place.x * u}px;top:${oy + MATERIALS * u}px;width:${place.w * u}px;height:${MATERIAL_HIGH * u}px;--c:${this.tone(row.id)}" @pointerenter=${() => { if (!this.#hold) this.pointed = row.id; }} @pointerleave=${() => { if (!this.#hold) this.pointed = ''; }} @dblclick=${short.laid && card ? () => desk.open(card.id) : null}>
      <div class="face" title=${row.kind === 'dance' ? sung('danceUse') : nothing} @click=${row.kind === 'dance' && card ? () => desk.open(card.id) : null}>${shown ? html`<img src=${shown.thumb || shown.url} alt="" draggable="false">` : this.field('tell', row.tell, words('tell'), (now, text) => { now.materials.find(one)!.tell = text; }, row.id + 'tell')}</div>
      ${row.kind === 'dance' && !this.still ? html`<button type="button" class="x" aria-label=${sung('dropDance')} title=${sung('dropDance')} @click=${() => this.#dropDance(row.id)}>×</button>` : ''}${this.field('name', row.name, words('name'), (now, text) => { now.materials.find(one)!.name = text; }, row.id + 'name')}</div>`;
  }
  #lyrics() {
    const song = this.#song!, view = this.#view, { u, ox, oy } = this.#page, scale = WIDE * u / (view.to - view.from), lines = (song.lines || []).filter(line => line.from >= view.from - .05 && line.from < view.to - .2), held = this.#hold && this.#cuts.find(row => row.cut.id === this.#hold!.id), through = held && lineAt(song, held.to);
    return lines.map((line, at) => { const next = lines[at + 1]?.from ?? view.to, said = line.text.split(/\s+/), room = Math.max(58 * u, (next - line.from) * scale - 16 * u), needs = weight(line.text) * LETTER * u, tight = room * (said.length > 1 ? 1.6 : 1) < needs; return html`<div class="lyric ${line === through ? 'cutin' : ''} ${tight ? 'tight' : ''}" style="left:${ox + LEFT * u + (line.from - view.from) * scale}px;top:${oy + LYRICS * u}px;max-width:${room}px">${said.map((word, n) => html`<span data-at=${line.from + (line.to - line.from) * n / said.length}>${word}</span> `)}</div>`; });
  }
  #parts(seconds: number) {
    const { u } = this.#page, view = this.#view; let end = -1;
    return (this.#song!.parts || []).map(part => { const x = part.from / seconds * WIDE + 4, name = partName(part.name); if (x < end) return ''; end = x + name.length * 17 + 10; return html`<span class="part ${part.from < view.to - .1 && part.to > view.from + .1 ? 'in' : ''}" style="left:${x * u}px">${name}</span>`; });
  }
  render() {
    const short = this.short!, { desk } = this, { u, ox, oy } = this.#page, spot = (x: number, y: number, more = '') => `left:${ox + x * u}px;top:${oy + y * u}px;${more}`, song = this.#song, { span } = short, ready = song && span, rows = ready ? this.#cuts : [], view = this.#view;
    const measuring = desk.board!.state?.short?.step === 'measure', waits = !short.cuts.length && (measuring || !ready ? 'listening' : this.writing ? 'writing' : ''), used = usedMaterials(short) as ShortMaterial[], pictures = used.filter(row => !row.card).length, long = span ? span.to - span.from : 0, right = `right:${ox + LEFT * u}px;`, places = materialSpots(short.materials);
    const seen = rows.filter(row => row.to > view.from + .3 && row.from < view.to - .3), foot = (second: number) => (Math.max(view.from, Math.min(view.to, second)) - view.from) / (view.to - view.from) * WIDE;
    return html`<canvas class="threads"></canvas><canvas class="song"></canvas><div class="head" style=${spot(LEFT, 58)}>${this.field('title', short.title || (waits ? short.songs?.find(row => row.card === short.song)?.title ?? '' : ''), words('title'), (now: Short, text: string) => { now.title = text; }, 'title')}${short.cuts.length ? this.field('story', short.story, sung('story'), (now: Short, text: string) => { now.story = text; }, 'story') : ''}</div>
      ${ready ? html`<div class="sum" style="${right}top:${oy + 54 * u}px">${short.whole ? html`<b>${clock(long)}</b>` : html`<b>${Math.round(long)}</b>${sung('second')}`}${short.cuts.length ? ' · ' + sung('sum', { n: short.cuts.length, m: howLong(short.cuts.length, pictures) }) : ''}</div>` : ''}
      ${short.laid ? '' : html`<div class="how" style="${right}top:${oy + 112 * u}px"><button type="button" @click=${() => desk.go(desk.boards.short({ do: 'back' }))}>${sung('songs')}</button>${ready && song.seconds > WHOLE_FROM ? [false, true].map(whole => html`<button type="button" aria-pressed=${Boolean(short.whole) === whole} @click=${() => { this.seen = 0; desk.go(desk.boards.short({ do: 'span', whole })); }}>${sung(whole ? 'whole' : 'part')}</button>`) : ''}</div>`}
      <div class=${this.#sliding || this.#hold ? 'sliding' : ''}>${ready ? html`<div class="strip ${short.whole ? 'whole' : ''}" title=${short.whole ? sung('strip') : ''} style=${spot(LEFT, STRIP, `width:${WIDE * u}px;height:${STRIP_HIGH * u}px`)} @pointerdown=${(event: PointerEvent) => this.#slide(event)}><div class="lens" style="left:${view.from / song.seconds * 100}%;width:${(view.to - view.from) / song.seconds * 100}%"></div>${this.#parts(song.seconds)}</div>
        <div class="run ${this.#arrive ? 'arriving' : ''}" style=${spot(LEFT, CUTS, `width:${WIDE * u}px;height:${CUT_HIGH * u}px`)}>${repeat(rows, row => row.cut.id, (row, at) => this.#cut(row, at))}</div>
        ${seen.map(({ cut, from, to }) => html`<i class="foot" data-cut=${cut.id} style=${spot(LEFT + foot(from), FOOT, `width:${(foot(to) - foot(from)) * u}px`)}></i>`)}
        <div class="river" style=${spot(LEFT, RIVER, `width:${WIDE * u}px;height:${RIVER_HIGH * u}px`)} @pointerdown=${(event: PointerEvent) => this.hear(this.#second(event))}></div>${this.#lyrics()}${song.timing === 'not measured' && short.cuts.length ? html`<div class="untimed" style=${spot(LEFT, LYRICS)}>${sung('untimed')}</div>` : ''}<div class="needle" style="top:${oy + (CUTS - 14) * u}px;height:${460 * u}px"></div>` : ''}</div>
      ${waits ? html`<div class="wait-text shine" style=${spot(LEFT, CUTS + 150)}>${sung(waits)}${this.writing ? html` <span class="ran"><awiw-canvas-since .from=${this.writing.at}></awiw-canvas-since></span>` : ''}</div>` : ''}
      ${repeat(short.materials.filter(row => places.has(row.id)), row => row.id, row => this.#material(row, places.get(row.id)!))}
      ${short.cuts.length && !this.still && !short.materials.some(row => row.kind === 'dance') ? html`<button type="button" class="add" style=${spot(places.end, MATERIALS + 40)} @click=${() => this.#bringDance()}>${sung('addDance')}</button>` : ''}`;
  }
}
customElements.define('awiw-canvas-mv', CanvasMv);
declare global { interface HTMLElementTagNameMap { 'awiw-canvas-mv': CanvasMv } }
