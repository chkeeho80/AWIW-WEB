// One card on the board. A picture or video is shown first, with what it is told on its corners, its name and what it is to show
// under it, and one line for what is wrong; the rest stands in the box it is made in (making-box.ts).
import { css, html, nothing } from 'lit';
import { live } from 'lit/directives/live.js';
import { angleUrl, assetUrl, voiceUrl } from '../../data/director-board.ts';
import type { Card, Result, Shown } from '../../data/director-types.ts';
import { base, motionReduced } from '../../parts/base.ts';
import { againLine, findingsOf, sentLine } from './findings.ts';
import { modelChipLabel, modelFace, modelFaceStyles } from '../../parts/model-chooser/chooser.ts';
import { ICON } from './icons.ts';
import { chooseModel, hasModel, modelOf } from './making-engine.ts';
import { deskStyles, DeskPart } from './part.ts';
import { CAST_MODELS, cutNumber, faceBar, REF_VIEWS, TAKES } from './rules.ts';
import { tr } from './words.ts';
import './player.ts';
import './since.ts';
import './song.ts';
import './weave.ts';
import type { CanvasWeave } from './weave.ts';

const EMPTY = { text: '', image: 'emptyImage', video: 'emptyVideo', audio: 'emptyVoice', character: 'emptyCast' };

export class CanvasCard extends DeskPart {
  static properties = { card: { attribute: false }, small: { type: Boolean }, unsmall: { state: true }, picked: { type: Boolean, reflect: true }, naming: { state: true }, heard: { state: true }, unfolding: { state: true } };
  declare card: Card;
  /** Seen from afar, or off the screen: a small picture will do. */
  declare small: boolean;
  /** The address of a small picture that could not be had. */
  declare unsmall: string;
  declare picked: boolean;
  /** Its name is being typed. */
  declare naming: boolean;
  /** Its video plays with its own bar and sound. */
  declare heard: boolean;
  /** It has just been made: its picture is coming out of the strands it was woven from. */
  declare unfolding: boolean;
  #making = false; #since = '';
  static styles = [base, deskStyles, modelFaceStyles, css`
    :host { position: absolute; cursor: grab; transition: translate var(--duration-fast), opacity var(--duration-base); }
    /* A line in the hand: what it cannot go into steps back, what it can comes a little nearer. */
    :host([away]) { opacity: .28; }
    :host([near])::after, :host([took])::after { content: ""; position: absolute; inset: 0; border-radius: var(--radius-16); color: var(--lit); box-shadow: var(--shadow-canvas-near); pointer-events: none; }
    :host([took])::after { animation: took 1.1s ease-out both; }
    @keyframes took { to { opacity: 0; } }
    :host-context([data-motion=reduced])::after { animation: none; }
    .body { position: relative; overflow: hidden; border-radius: var(--radius-16); background: var(--canvas-card); box-shadow: var(--shadow-canvas-card); }
    :host(:hover) .body { box-shadow: var(--shadow-canvas-card-lit); }
    :host([picked]) .body { box-shadow: var(--shadow-canvas-picked); }
    :host([busy]) .body { box-shadow: var(--shadow-canvas-picked); animation: beat 1.6s ease-in-out infinite; }
    @keyframes beat { 50% { box-shadow: var(--shadow-canvas-busy); } }
    :host-context([data-motion=reduced]) .body { animation: none; }
    :host([target]) { border-radius: var(--radius-16); box-shadow: var(--shadow-canvas-target); }
    :host([unused]) { opacity: .45; }
    :host([unused]:hover), :host([unused][picked]) { opacity: 1; }
    .pictured { padding: 6px 6px 0; }

    .port { position: absolute; top: 50%; width: 22px; height: 22px; margin-top: -11px; padding: 0; border: 1px solid var(--canvas-line); border-radius: var(--radius-50pct); background: var(--canvas-panel); color: var(--canvas-soft); font-size: var(--font-size-15); line-height: 1; cursor: crosshair; opacity: 0; transition: opacity var(--duration-fast); }
    .port[data-port=in] { left: -30px; } .port[data-port=out] { right: -30px; }
    :host(:hover) .port, :host([picked]) .port { opacity: 1; }
    .port:hover { border-color: var(--canvas-accent); color: var(--canvas-accent); }

    .head { display: flex; align-items: center; gap: 6px; padding: 11px 14px 3px; font-size: var(--font-size-14); font-weight: var(--weight-bold); line-height: 1.35; white-space: nowrap; }
    .head svg { width: 14px; height: 14px; color: var(--canvas-soft); }
    .size { flex: none; margin-left: auto; color: var(--canvas-soft); font-size: var(--font-size-12); font-weight: var(--weight-medium); font-variant-numeric: tabular-nums; }
    :host([narrow]) .size, :host([narrow]) .inset, :host([narrow]) .why:not(.put) { display: none; }
    .title { flex: 1 1 auto; min-width: 40px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    input.title { height: 22px; padding: 0 4px; border: 0; border-radius: var(--radius-4); background: var(--canvas-panel); box-shadow: var(--shadow-canvas-focus); outline: none; user-select: text; }
    .again { display: inline-grid; place-items: center; flex: none; width: 16px; height: 16px; border-radius: var(--radius-50pct); background: color-mix(in srgb, var(--canvas-stage) 22%, transparent); color: var(--canvas-stage); font-size: var(--font-size-11); cursor: help; }
    .take-name { flex: none; padding: 0 6px; border-radius: var(--radius-4); background: var(--canvas-panel); color: var(--canvas-soft); font-size: var(--font-size-11); }
    .face { flex: none; margin-left: auto; padding: 1px 6px; border-radius: var(--radius-pill); background: var(--canvas-hover); color: var(--canvas-soft); font-size: var(--font-size-11); font-weight: var(--weight-regular); font-variant-numeric: tabular-nums; white-space: nowrap; }
    .face.good { --tint: var(--canvas-ok-ink); } .face.mid { --tint: var(--canvas-warn-ink); } .face.low { --tint: var(--canvas-bad); }
    .face.good, .face.mid, .face.low { background: color-mix(in srgb, var(--tint) 18%, transparent); color: var(--tint); }

    textarea { display: block; width: 100%; min-height: 120px; max-height: 320px; padding: 6px 14px 14px; border: 0; outline: none; resize: none; background: transparent; font-size: var(--font-size-13); line-height: 1.6; field-sizing: content; scrollbar-width: thin; cursor: text; user-select: text; }
    textarea.long:not(:focus) { mask-image: linear-gradient(to bottom, var(--canvas-black) calc(100% - 28px), transparent); }

    .frame { position: relative; width: 100%; overflow: hidden; border-radius: var(--radius-12); background: var(--canvas-black); }
    .frame.bare { background: var(--canvas-card); }
    .shaded::after { content: ""; position: absolute; inset: 0; background: linear-gradient(180deg, color-mix(in srgb, var(--canvas-black) 34%, transparent) 0, transparent 24%, transparent 68%, color-mix(in srgb, var(--canvas-black) 42%, transparent) 100%); pointer-events: none; }
    .media { display: block; width: 100%; height: 100%; object-fit: cover; pointer-events: none; }
    .media[controls] { position: relative; z-index: var(--layer-canvas-1); pointer-events: auto; cursor: auto; }
    .empty, .wait { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; padding: 18px; color: var(--canvas-soft); font-size: var(--font-size-13); line-height: 1.5; text-align: center; }
    .empty svg { width: 26px; height: 26px; opacity: .7; }
    .failed .empty { color: var(--canvas-bad); background: linear-gradient(135deg, color-mix(in srgb, var(--canvas-bad) 10%, transparent), transparent 70%); }
    .making { position: absolute; z-index: var(--layer-canvas-1); inset: auto 0 0; padding: 34px 14px 11px; background: linear-gradient(180deg, transparent, var(--canvas-shade)); color: var(--canvas-white); font-size: var(--font-size-13); font-weight: var(--weight-medium); line-height: 1.3; }
    .making awiw-canvas-since { display: block; font-size: var(--font-size-28); font-weight: var(--weight-bold); line-height: 1.15; }
    .plain .empty, .plain .wait { position: static; padding: 14px 8px; }

    /* (No blur behind them: with lines moving under the cards it cost three quarters of every picture drawn.) */
    .badge { position: absolute; z-index: var(--layer-canvas-2); display: inline-flex; align-items: center; gap: 5px; max-width: calc(100% - 16px); height: 22px; padding: 0 8px; border: 0; border-radius: var(--radius-pill); background: var(--canvas-glass-lit); box-shadow: var(--shadow-canvas-glass); color: var(--canvas-white); font-size: var(--font-size-11); font-weight: var(--weight-medium); line-height: 1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .badge svg { width: 12px; height: 12px; }
    .badge .dot { color: var(--canvas-soft); box-shadow: var(--shadow-canvas-halo); }
    .kind { top: 7px; left: 7px; } .standing { top: 7px; right: 7px; }
    .count { right: 7px; bottom: 7px; cursor: pointer; }
    .count:hover, .count.open { background: var(--canvas-glass-lit); box-shadow: var(--shadow-canvas-focus); }
    .inset { position: absolute; z-index: var(--layer-canvas-2); left: 7px; bottom: 7px; width: 22%; min-width: 52px; max-width: 84px; overflow: hidden; border-radius: var(--radius-7); background: var(--canvas-black); box-shadow: var(--shadow-canvas-inset); color: var(--canvas-white); }
    .inset img, .inset .film { display: grid; place-items: center; width: 100%; aspect-ratio: 16 / 9; object-fit: cover; }
    .inset em { position: absolute; inset: auto 0 0; overflow: hidden; background: var(--canvas-shade); font-size: var(--font-size-10); font-style: normal; font-weight: var(--weight-bold); line-height: 14px; text-align: center; white-space: nowrap; text-overflow: ellipsis; }
    .play, .large { position: absolute; z-index: var(--layer-canvas-3); display: grid; place-items: center; padding: 0; border: 0; background: var(--canvas-glass); box-shadow: var(--shadow-canvas-glass); color: var(--canvas-white); cursor: pointer; opacity: 0; transition: opacity var(--duration-fast), transform var(--duration-fast); }
    .play { left: 50%; top: 50%; width: 44px; height: 44px; margin: -22px 0 0 -22px; border-radius: var(--radius-50pct); }
    .play svg { width: 17px; height: 17px; }
    .play:hover { transform: scale(1.06); }
    .large { right: 8px; bottom: 8px; width: 30px; height: 30px; border-radius: var(--radius-9); }
    .count ~ .large { bottom: 40px; }
    .play:hover, .large:hover { background: var(--canvas-glass-lit); }
    :host(:hover) .play, :host(:hover) .large, .play:focus-visible, .large:focus-visible { opacity: 1; }

    .foot { display: flex; align-items: flex-start; gap: 8px; padding: 9px 8px 11px; }
    .foot > div { flex: 1; min-width: 0; }
    .foot .head { padding: 0; }
    /* The model it is made with: its round picture, which opens to its name over the title when the card is pointed at. */
    .made-with { position: relative; flex: none; width: 24px; height: 24px; }
    .made-with button { position: absolute; z-index: var(--layer-canvas-1); right: 0; top: 0; display: flex; flex-direction: row-reverse; align-items: center; gap: 7px; max-width: 24px; height: 24px; padding: 0 1px; overflow: hidden; border: 0; border-radius: var(--radius-pill); background: var(--canvas-panel); color: var(--canvas-ink); font: inherit; font-size: var(--font-size-12); font-weight: var(--weight-regular); white-space: nowrap; cursor: pointer; transition: max-width var(--duration-base) var(--ease-out), background var(--duration-fast); }
    .made-with .cut { padding-left: 11px; opacity: 0; transition: opacity var(--duration-fast); }
    :host(:hover) .made-with button, :host([picked]) .made-with button, .made-with button:focus-visible { max-width: 210px; }
    :host(:hover) .made-with .cut, :host([picked]) .made-with .cut, .made-with button:focus-visible .cut { opacity: 1; }
    .made-with button:hover { background: var(--canvas-accent-soft); }
    .why { margin-top: 2px; overflow: hidden; color: var(--canvas-soft); font-size: var(--font-size-12); line-height: 1.4; text-overflow: ellipsis; white-space: nowrap; }
    .why b { color: var(--canvas-ink); font-weight: var(--weight-medium); }
    .wrong { display: flex; align-items: center; gap: 7px; margin: 0 2px 8px; padding: 6px 9px; border-radius: var(--radius-9); background: color-mix(in srgb, var(--canvas-warn) 10%, transparent); color: var(--canvas-warn-ink); font-size: var(--font-size-12); line-height: 1.35; font-weight: var(--weight-medium); }
    .wrong i { display: grid; place-items: center; flex: none; width: 16px; height: 16px; border-radius: var(--radius-50pct); background: color-mix(in srgb, var(--canvas-warn) 22%, transparent); font-size: var(--font-size-11); font-style: normal; font-weight: var(--weight-bold); }
    .wrong span { flex: 1; }
    .takes { display: flex; flex-wrap: wrap; gap: 6px; margin: 0 2px 8px; }
    .takes button { position: relative; width: 72px; aspect-ratio: 16 / 9; padding: 0; overflow: hidden; border: 1px solid var(--canvas-line); border-radius: var(--radius-6); background: var(--canvas-black); color: var(--canvas-soft); cursor: pointer; }
    .takes button:hover { border-color: var(--canvas-accent); }
    .takes button.off { border-color: var(--canvas-bad); }
    .takes img, .takes video { display: block; width: 100%; height: 100%; object-fit: cover; pointer-events: none; }
    .takes svg { margin: auto; }
    .takes b { position: absolute; left: 3px; top: 3px; min-width: 16px; padding: 0 4px; border-radius: var(--radius-4); background: var(--canvas-shade); color: var(--canvas-white); font-size: var(--font-size-11); line-height: 16px; }
    .choose { display: flex; flex-direction: column; gap: 6px; margin: 0 2px 8px; padding: 8px 8px 2px; }
    .choose .btn { width: 100%; height: 32px; border-radius: var(--radius-10); }
    .choose p { font-size: var(--font-size-13); text-align: center; }
    .chosen { padding: 7px 0; border-radius: var(--radius-10); background: var(--canvas-done); color: var(--canvas-white); font-weight: var(--weight-bold); }

    .plain { display: flex; flex-direction: column; gap: 8px; padding: 6px 10px 12px; }
    .over { position: absolute; z-index: var(--layer-canvas-2); inset: auto 0 0; padding: 28px 10px 9px; background: linear-gradient(180deg, transparent, var(--canvas-shade)); color: var(--canvas-white); }
    .views { display: grid; grid-template-columns: repeat(7, 1fr); gap: 3px; margin-top: 6px; }
    .views.angles { grid-template-columns: repeat(5, 1fr); }
    .views > * { display: grid; place-items: center; aspect-ratio: 2 / 3; padding: 0; overflow: hidden; border: 0; border-radius: var(--radius-4); background: var(--canvas-black); box-shadow: var(--shadow-canvas-line); cursor: zoom-in; }
    .views > span { background: var(--canvas-card); cursor: default; }
    .views > .review { box-shadow: var(--shadow-canvas-warm); }
    .views img { width: 100%; height: 100%; object-fit: cover; object-position: 50% 20%; }
    .views .spin { width: 12px; height: 12px; }
    .voice { display: flex; align-items: center; gap: 6px; margin-top: 6px; }
    .voice awiw-canvas-player { flex: 1; }
    .wear { margin: 6px -6px 0; padding: 8px 12px 10px; overflow: hidden; border-top: 1px solid var(--canvas-line); font-size: var(--font-size-12); text-overflow: ellipsis; white-space: nowrap; }
    .wear.none { color: var(--canvas-soft); font-style: italic; }
    .faces { display: grid; grid-template-columns: repeat(2, 1fr); gap: 6px; }
    .faces > * { position: relative; aspect-ratio: 2 / 3; padding: 0; overflow: hidden; border: 1px solid var(--canvas-line); border-radius: var(--radius-10); background: var(--canvas-black); color: var(--canvas-white); cursor: pointer; }
    .faces > .wait { padding: 8px; background: var(--canvas-card); color: var(--canvas-soft); font-size: var(--font-size-12); cursor: default; }
    .faces img { display: block; width: 100%; height: 100%; object-fit: contain; }
    .faces button span, .faces em { position: absolute; left: 6px; padding: 3px 8px; border-radius: var(--radius-8); background: var(--canvas-shade); font-size: var(--font-size-12); font-style: normal; }
    .faces em { top: 6px; } .faces button span { bottom: 6px; opacity: 0; transition: opacity var(--duration-fast); }
    .faces button:hover, .faces button:focus-visible { border-color: var(--canvas-accent); outline: none; }
    .faces button:hover span, .faces button:focus-visible span { opacity: 1; }
    .more { display: flex; flex-direction: column; gap: 8px; margin: 6px -6px 0; padding: 10px; border-top: 1px solid var(--canvas-line); color: var(--canvas-soft); font-size: var(--font-size-12); }
    .more img { display: block; width: 100%; border-radius: var(--radius-8); }
  `];

  get #view() { return this.desk.view; }
  get #own(): Result | undefined { return this.#view.result(this.card); }

  willUpdate() {
    // Made while it stood here (not when the board is opened): the picture is drawn out of the strands once it can be seen.
    const making = this.#view.working(this.card);
    if (this.#making && !making && ['image', 'video'].includes(this.card.kind) && this.#own?.status === 'done' && !motionReduced()) { this.unfolding = true; setTimeout(() => { this.unfolding = false; }, 8000); }
    this.#making = making;
    const active = this.desk.board!.state?.active;
    if (making) this.#since = active?.nodeId === this.card.id ? active.startedAt : '';
    if (!this.picked && this.heard) { this.heard = false; this.renderRoot.querySelector('video')?.pause(); }
  }
  updated() { const words = this.renderRoot.querySelector('textarea'); words?.classList.toggle('long', words.scrollHeight > words.clientHeight + 1); }
  /** Types a new name where the name stands. */
  rename() { this.naming = true; void this.updateComplete.then(() => { const field = this.renderRoot.querySelector<HTMLInputElement>('input.title'); field?.focus(); field?.select(); }); }
  focusWords() { this.renderRoot.querySelector('textarea')?.focus({ preventScroll: true }); }
  /** The card's own video, for the frame strip and for "wrong at this moment". */
  get video() { return this.renderRoot.querySelector<HTMLVideoElement>('video.media'); }

  #sized = (event: Event) => {
    const media = event.target as HTMLImageElement & HTMLVideoElement;
    this.desk.sized(this.card, [media.naturalWidth || media.videoWidth, media.naturalHeight || media.videoHeight]);
  };
  /** Its picture (or the first of its video) can be seen: its colours are read, and if it was just made it unfolds. */
  #seen = (event: Event) => {
    const media = event.target as HTMLImageElement | HTMLVideoElement, key = this.desk.media(this.card)?.key;
    if (key) this.desk.strands.learn(key, media);
    if (this.unfolding) void this.renderRoot.querySelector<CanvasWeave>('awiw-canvas-weave')?.unfold(media).then(() => { this.unfolding = false; });
  };
  #listen() {
    if (!this.picked || this.desk.picked.size > 1) this.desk.pick([this.card.id]);
    this.heard = true;
    void this.updateComplete.then(() => this.video?.play().catch(() => {}));
  }

  #title(shown?: string) {
    const { card } = this, take = this.#view.takeName(card), old = this.#view.outdated(card), name = this.#view.titleOf(card), text = shown ?? take?.base ?? name;
    const keep = (event: Event) => { if (!this.naming) return; this.naming = false; this.desk.rename(card, (event.target as HTMLInputElement).value.trim().slice(0, 120)); };
    const keys = (event: KeyboardEvent) => { event.stopPropagation(); if (event.key === 'Enter' || event.key === 'Escape') { event.preventDefault(); (event.target as HTMLElement).blur(); } };
    return html`${old.length ? html`<span class="again" title=${tr('outdated', { from: old.map(row => this.#view.titleOf(row)).join(', ') })}>↻</span>` : ''}
      ${take ? html`<span class="take-name">${take.no}</span>` : ''}
      ${this.naming ? html`<input class="title" .value=${text} maxlength="120" @blur=${keep} @keydown=${keys}>` : html`<span class="title" data-name title=${name}>${text}</span>`}`;
  }
  /** How alike the made face is to its character's; a face far off is too small to look like anyone, so it is shown, not judged. */
  #face() {
    const face = this.#own?.status === 'done' ? this.#own.face : undefined;
    if (!face) return '';
    if (!Number.isFinite(face.score)) return html`<span class="face" title=${tr('faceNoneHint')}>${tr('faceNone')}</span>`;
    const people = face.people?.length ? face.people : [face], n = face.score!.toFixed(2);
    if (people.some(row => row.far) && !people.some(row => !row.far && Number.isFinite(row.score))) return html`<span class="face" title=${tr('faceFarHint')}>${tr('faceFar', { n })}</span>`;
    const bar = faceBar(face.people ? Math.max(...face.people.map(row => Math.abs(Number(row.angle) || 0))) : face.angle), level = face.score! >= bar.good ? 'good' : face.score! >= bar.fine ? 'mid' : 'low';
    const turned = Number.isFinite(face.angle) ? ` ${tr('faceAngle', { a: Math.abs(face.angle!), side: tr(face.angle! < 0 ? 'faceLeft' : 'faceRight') })}.` : '', front = Number.isFinite(face.front) ? ' ' + tr('faceFront', { n: face.front!.toFixed(2) }) : '';
    return html`<span class="face ${level}" title="${tr('face', { n })} — ${tr('faceHint')}${turned}${front}">${tr('face', { n })}</span>`;
  }
  #head(extra?: unknown) { const { card } = this, size = card.size || this.desk.media(card)?.size; return html`<div class="head">${ICON[card.kind]}${this.#title()}${this.#face()}${size ? html`<span class="size">${size[0]} × ${size[1]}</span>` : ''}${extra}${this.#madeWith()}</div>`; }
  #madeWith() {
    const { card, desk } = this;
    if (!hasModel(desk, card)) return '';
    const { choice, name } = modelOf(desk, card);
    return html`<span class="made-with"><button type="button" aria-label=${modelChipLabel(name)} @click=${() => chooseModel(desk, card, this)}>${modelFace(choice, name)}</button></span>`;
  }
  #waiting() {
    const own = this.#own, active = this.desk.board!.state?.active;
    return html`<div class="wait"><span class="spin"></span><span>${active?.nodeId === this.card.id ? html`${tr('running')} · <awiw-canvas-since .from=${active.startedAt}></awiw-canvas-since>` : tr(own?.status || 'queued')}</span></div>`;
  }
  /** On a picture's frame: how long it has been at it, at the foot of the weave. */
  #pace() {
    const own = this.#own, active = this.desk.board!.state?.active;
    return html`<div class="making">${active?.nodeId === this.card.id ? html`<awiw-canvas-since .from=${active.startedAt}></awiw-canvas-since>${tr('running')}` : tr(own?.status || 'queued')}</div>`;
  }
  #empty(hint: string) { const own = this.#own; return html`<div class="empty">${ICON[this.card.kind]}<span>${own?.status === 'failed' ? own.error || tr('failed') : tr(hint)}</span></div>`; }
  #media(shown: Shown) {
    // (A small picture does not tell the card's size, so one whose size is not known yet reads the original.)
    if (this.small && !this.picked && !this.heard && !this.unfolding && shown.thumb && shown.thumb !== this.unsmall && (this.card.size || shown.size))
      return html`<img class="media" src=${shown.thumb} alt="" draggable="false" @load=${this.#seen} @error=${() => { this.unsmall = shown.thumb!; }}>`;
    return shown.kind === 'video'
      ? html`<video class="media" src="${shown.url}#t=0.1" poster=${shown.thumb || nothing} preload="metadata" playsinline ?loop=${!this.heard} .muted=${!this.heard} ?controls=${this.heard} @loadedmetadata=${this.#sized} @loadeddata=${this.#seen}></video>`
      : html`<img class="media" src=${shown.url} alt="" draggable="false" @load=${(event: Event) => { this.#sized(event); this.#seen(event); }}>`;
  }
  #peek(shown: Shown | null, label: string, ratio: number) {
    return (event: Event) => { if (shown && shown.kind !== 'audio') this.desk.hover({ shown, label, ratio, near: (event.currentTarget as HTMLElement).getBoundingClientRect() }); };
  }

  // --- pictures and videos -------------------------------------------------
  #startsOn() {
    const { card } = this, view = this.#view, inputs = view.inputs(card).filter(row => view.live(row));
    const from = card.kind === 'video' && card.mode !== 'join' ? inputs.find(row => row.kind === 'image' || row.kind === 'video' && row.mode !== 'join') : undefined;
    if (from) {
      const above = cutNumber(from.title) && cutNumber(from.title).toLowerCase() === cutNumber(card.title).toLowerCase() || this.desk.board!.groups.some(group => view.isCutGroup(group) && group.nodeIds.includes(card.id) && group.nodeIds.includes(from.id));
      return { card: from, word: tr(from.kind === 'video' ? 'insetFromEnd' : 'insetStart'), label: tr(from.kind === 'video' ? 'startFromEnd' : above ? 'startFromAbove' : 'startFromCard', { t: view.titleOf(from) }) };
    }
    const made = this.#own?.status === 'done' && (this.#own.steps?.length || 0) > 1, base = card.kind === 'image' && !made ? inputs.find(row => row.kind === 'image') : undefined;
    return base ? { card: base, word: tr('insetBase'), label: tr('baseFrom', { t: view.titleOf(base) }) } : null;
  }
  #pictured() {
    const { card, desk } = this, view = this.#view, own = this.#own, shown = desk.media(card), busy = view.working(card), failed = own?.status === 'failed', done = own?.status === 'done';
    const { standing, wrong, checks } = findingsOf(desk, card), start = this.#startsOn(), startShown = start && desk.media(start.card), still = startShown?.kind === 'image' ? startShown : null;
    const seconds = card.kind === 'video' ? Number(own?.seconds || card.seconds) || 0 : 0, takes = view.takesOf(card), open = desk.takesOpen.has(card.id), quiet = !busy && !this.heard;
    const cuts = view.cutsStarted(card), again = againLine(own), sent = sentLine(own), off = checks.filter(row => row.tone === 'off');
    const line = (text: string, title = text, put = '') => text ? html`<div class="why ${put}" title=${title}>${text}</div>` : '';
    return html`<div class="frame ${failed ? 'failed' : busy || this.heard ? '' : 'shaded'} ${shown ? '' : 'bare'}" style="aspect-ratio:${(1 / desk.shape(card)).toFixed(4)}">
        ${shown ? this.#media(shown) : busy ? '' : this.#empty(card.mode === 'join' ? 'emptyJoin' : card.mode === 'motion' ? 'emptyMotion' : EMPTY[card.kind])}
        ${busy || this.unfolding || !shown && !failed ? html`<awiw-canvas-weave .desk=${desk} .card=${card} .since=${busy || this.unfolding ? this.#since : ''} .usual=${view.usualSeconds(card)}></awiw-canvas-weave>` : ''}
        ${busy ? this.#pace() : ''}
        <span class="badge kind">${ICON[card.kind]}${seconds ? tr('secShort', { n: Math.round(seconds * 10) / 10 }) : tr(card.kind)}</span>
        ${standing ? html`<span class="badge standing ${standing.tone}" title=${standing.text}><i class="dot"></i>${standing.text}</span>` : ''}
        ${quiet && !failed && start ? html`<span class="inset" title=${start.label}>${still ? html`<img src=${still.url} alt="" loading="lazy" draggable="false">` : html`<span class="film">${ICON.video}</span>`}<em>${start.word}</em></span>` : ''}
        ${quiet && takes.length ? html`<button type="button" class="badge count ${open ? 'open' : ''}" title=${tr('takesStripHint')} @click=${() => { if (!desk.takesOpen.delete(card.id)) desk.takesOpen.add(card.id); desk.paint(); }}>${tr('takesChip', { n: takes.length + 1 })}</button>` : ''}
        ${quiet && shown?.kind === 'video' ? html`<button type="button" class="play" aria-label=${tr('play')} title=${tr('play')} @click=${this.#listen}>${ICON.play}</button>` : ''}
        ${done && shown && !this.heard ? html`<button type="button" class="large" aria-label=${tr('viewLarge')} title=${tr('viewLarge')} @click=${() => { desk.large = card.id; desk.paint(); }}>${ICON.large}</button>` : ''}
      </div>
      <div class="foot"><div><div class="head">${this.#title()}</div>
        ${line((card.intent || '').replace(/^[\s✓⚠!·]+/, '').trim())}${line(again)}
        ${done && own.faceLaugh?.length ? line(tr('cardFaceLaugh', { who: own.faceLaugh.join(', ') }), tr('cardFaceLaughHint')) : ''}
        ${done && own.faceUnsure?.length ? line(tr('cardFaceUnsure', { who: own.faceUnsure.join(', ') }), tr('cardFaceUnsureHint')) : ''}
        ${line(sent, `${sent} — ${tr('cardSentHint')}`, 'put')}
        ${cuts.length ? html`<div class="why put"><b>${tr(view.pendingIn(card) ? 'usedInPending' : 'usedInLabel')}</b> ${cuts.map(cut => 'C' + cut).join(' · ')}</div>` : ''}</div>${this.#face()}${this.#madeWith()}</div>
      ${wrong.length ? html`<div class="wrong" title=${wrong.join('\n')}><i>!</i><span class="cut">${wrong[0]}</span>${off.length > 1 ? html`<b>+${off.length - 1}</b>` : ''}</div>` : ''}
      ${open && takes.length ? html`<div class="takes">${takes.map(row => this.#take(row))}</div>` : ''}
      ${this.#choose()}`;
  }
  #take(row: Card) {
    const shown = this.desk.media(row), check = this.#view.result(row)?.check, n = this.#view.takeNo(row), label = tr('takesNo', { n }) + (check?.note ? ' · ' + check.note : '');
    return html`<button type="button" class=${check && !check.ok ? 'off' : ''} title=${label} @click=${() => { this.desk.look = { what: 'takes', card: this.card.id, at: row.id }; this.desk.peek = null; this.desk.paint(); }}
      @pointerenter=${this.#peek(shown, label, this.desk.shape(row))} @pointerleave=${() => this.desk.hover(null)}>
      ${!shown ? '' : shown.kind === 'video' ? html`<video src="${shown.url}#t=0.1" preload="metadata" muted playsinline></video>` : shown.kind === 'image' ? html`<img src=${shown.url} alt="" loading="lazy" draggable="false">` : ICON.audio}<b>${n}</b></button>`;
  }
  /** A voice candidate is chosen on the card itself; an earlier take is put back in use from it. */
  #choose() {
    const { card, desk } = this, own = this.#own, speaker = this.#view.voiceCandidate(card), { talk } = desk;
    if (own?.status !== 'done') return '';
    if (speaker) {
      const what = card.intent || (/voice:\s*([^.]+)/i.exec(card.prompt || '') || [])[1] || '', name = this.#view.titleOf(speaker);
      return html`<div class="choose">${what ? html`<p>${what}</p>` : ''}${talk.voiceKept[speaker.characterId!] === card.id ? html`<p class="chosen">${tr('voiceChosen', { name })}</p>`
        : html`<button type="button" class="btn lead" title=${tr('voiceKeepHint')} @click=${() => desk.go(talk.keepVoice(card))}>${tr(talk.voicePicking === card.id ? 'voiceSaving' : 'voicePick', { name })}</button>`}</div>`;
    }
    return own.earlier ? html`<div class="choose"><button type="button" class="btn lead" title=${tr('useTakeHint')} @click=${() => desk.go(desk.useTake(card.id))}>${tr('useTake')}</button></div>` : '';
  }

  // --- sounds and words ----------------------------------------------------
  #sound() {
    const { card, desk } = this, own = this.#own, shown = desk.media(card), busy = this.#view.working(card), kind = card.mode === 'music' ? 'Music' : card.mode === 'sound' ? 'SoundFx' : 'Voice';
    if (desk.songOf(card)) return html`${this.#head()}<awiw-canvas-song .desk=${desk} .card=${card}></awiw-canvas-song>`;
    return html`${this.#head()}<div class="plain ${own?.status === 'failed' ? 'failed' : ''}">
      ${own?.status === 'done' && own.check?.ok === false ? html`<p class="note bad">${tr('markOff', { note: own.check.note || '' })}</p>` : ''}
      ${shown ? html`<awiw-canvas-player .url=${shown.url} .label=${tr(kind[0].toLowerCase() + kind.slice(1))}></awiw-canvas-player>` : busy ? '' : this.#empty('empty' + kind)}
      ${busy ? this.#waiting() : ''}</div>${this.#choose()}`;
  }

  // --- people --------------------------------------------------------------
  #casting() {
    const { card, desk } = this, own = this.#own, faces = own?.candidates || [], busy = this.#view.working(card);
    return html`${this.#head()}<div class="plain ${own?.status === 'failed' ? 'failed' : ''}">${!faces.length && !busy ? this.#empty('emptyCast') : html`<p class="note">${tr(faces.length ? 'castPick' : 'castMaking')}</p>
      <div class="faces">${faces.map(face => html`<button type="button" @click=${() => { desk.look = { what: 'faces', card: card.id, at: face.assetId }; desk.paint(); }}><img src=${assetUrl(face.assetId)} alt="" draggable="false">${CAST_MODELS[face.model || ''] ? html`<em>${CAST_MODELS[face.model!]}</em>` : ''}<span>${tr('castLookHint')}</span></button>`)}
        ${busy ? this.#waiting() : ''}</div>${own?.status === 'failed' ? html`<p class="note bad">${own.error || tr('failed')}</p>` : ''}`}</div>`;
  }
  #person() {
    const { card, desk } = this, own = this.#own, shown = desk.media(card), set = desk.boards.anglesOf(card.characterId), angles = (set?.pictures || []).filter(row => row.target !== 0).sort((a, b) => a.target - b.target);
    const open = (what: 'views' | 'angles', at: string) => () => { desk.look = { what, card: card.id, at }; desk.paint(); };
    return html`<div class="frame" style="aspect-ratio:${(1 / desk.shape(card)).toFixed(4)}">${shown ? this.#media(shown) : this.#empty('emptyCast')}<div class="over head">${ICON.character}${this.#title()}</div></div>
      ${angles.length ? html`<div class="views angles" title=${tr('angleRowHint')}>${angles.map(row => { const name = desk.angleName(row.target); return html`<button type="button" aria-label=${name} title=${name} @click=${open('angles', row.file)}><img src=${angleUrl(card.characterId!, row.file, set!.madeAt)} alt="" loading="lazy" draggable="false"></button>`; })}</div>` : ''}
      ${own?.viewing || own?.review?.length ? html`<div class="views">${REF_VIEWS.map(view => this.#refView(view, own, open))}</div>` : ''}
      ${desk.boards.hasVoice(card.characterId) ? html`<div class="voice" title=${tr('castVoice')}>${ICON.audio}<awiw-canvas-player .url=${voiceUrl(card.characterId!)}></awiw-canvas-player></div>` : ''}
      <p class="wear ${card.wear ? '' : 'none'}" title=${card.wear ? tr('wearCaption', { wear: card.wear }) : tr('wearNoneHint')}>${card.wear ? tr('wearCaption', { wear: card.wear }) : tr('wearNone')}</p>
      ${this.#oneMore(own)}`;
  }
  /** A reference view: made, still being made, or waiting to be chosen in the Character menu (outlined). */
  #refView(view: string, own: Result, open: (what: 'views', at: string) => () => void) {
    const { card } = this, picture = card.pictures?.find(row => row.view === view), making = this.#view.working(card) && own.viewing && !own.views?.includes(view), review = own.review?.includes(view), score = own.scores?.[view]?.filter(Number.isFinite).at(-1);
    const name = tr('view_' + view) + (review ? ' · ' + tr('refReview') : score !== undefined && !making ? ' · ' + tr('refScore', { score: score.toFixed(2) }) : '');
    return picture && !making ? html`<button type="button" class=${review ? 'review' : ''} aria-label=${name} title=${name} @click=${open('views', picture.assetId)}><img src=${assetUrl(picture.assetId, 'thumbnail')} alt="" loading="lazy" draggable="false"></button>`
      : html`<span class=${review ? 'review' : ''} title=${name}>${making ? html`<i class="spin"></i>` : ''}</span>`;
  }
  /** One more picture of a chosen person waits for the person to say it is really them. */
  #oneMore(own?: Result) {
    const { card, desk } = this, answer = (assetId: string | null) => () => desk.go(desk.boards.answerView(card.id, assetId));
    if (own?.kind !== 'character') return '';
    if (own.view) return html`<div class="more"><img src=${assetUrl(own.view.assetId)} alt="" draggable="false" @load=${() => desk.shift()}><p>${tr('castViewAsk')}</p><div class="row"><button type="button" class="btn small lead" @click=${answer(own.view.assetId)}>${tr('castUse')}</button><button type="button" class="btn small" @click=${answer(null)}>${tr('castDrop')}</button></div></div>`;
    if (this.#view.working(card)) return html`<div class="more"><div class="row"><span class="spin"></span>${tr('castViewMaking')}${own.views ? ` (${own.views.length}/4)` : ''}</div></div>`;
    return own.status === 'failed' ? html`<div class="more"><p class="note bad">${own.error || tr('failed')}</p><div class="row"><button type="button" class="btn small" @click=${answer(null)}>${tr('aiClose')}</button></div></div>` : '';
  }

  render() {
    const { card, desk } = this, { kind } = card, port = (side: string, name: string) => html`<button type="button" class="port" data-port=${side} aria-label=${tr(name)}>+</button>`;
    const typed = (event: Event) => { card.text = (event.target as HTMLTextAreaElement).value; desk.boards.touch(); this.requestUpdate(); };
    const body = kind === 'text' ? html`${this.#head()}<textarea spellcheck="false" placeholder=${tr('textPlaceholder')} .value=${live(card.text || '')} @input=${typed}></textarea>`
      : kind === 'audio' ? this.#sound() : kind === 'character' ? card.casting ? this.#casting() : this.#person() : this.#pictured();
    return html`<div class="body ${['image', 'video'].includes(kind) || kind === 'character' && !card.casting ? 'pictured' : ''}">${body}</div>
      ${TAKES[kind].length && !this.#view.holds(card) ? port('in', 'addInput') : nothing}${port('out', 'addNext')}`;
  }
}
customElements.define('awiw-canvas-card', CanvasCard);
declare global { interface HTMLElementTagNameMap { 'awiw-canvas-card': CanvasCard } }
