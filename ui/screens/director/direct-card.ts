// A card made by hand as it stands on the board: what it shows, its name, and the model that makes it. Everything else is in the
// card opened (open-card.ts), which a press brings.
import { css, html } from 'lit';
import { live } from 'lit/directives/live.js';
import type { Card, Shown } from '../../data/director-types.ts';
import { base, motionReduced } from '../../parts/base.ts';
import { modelDot, modelFaceStyles } from '../../parts/model-chooser/chooser.ts';
import { DIRECT_ROLES, kindOf } from '../../../shared/canvas-direct.js';
import { isSound, materials, modelIn, nameOf, onwards, outOfDate, say, weavesWords } from './direct.ts';
import { ICON } from './icons.ts';
import { DeskPart, deskStyles } from './part.ts';
import { picturesOf } from './person-view.ts';
import { words as shortWords } from './short-rules.ts';
import { tr } from './words.ts';
import './since.ts';
import './wave.ts';
import type { CanvasWeave } from './weave.ts';
import './weave.ts';

export class DirectCard extends DeskPart {
  static properties = { card: { attribute: false }, small: { type: Boolean }, picked: { type: Boolean, reflect: true }, unfolding: { state: true }, hovered: { state: true }, sounding: { state: true } };
  declare card: Card;
  /** Seen from afar: a small picture is enough. */
  declare small: boolean;
  declare picked: boolean;
  /** Just made: the picture is being drawn out of the strands. */
  declare unfolding: boolean;
  /** The pointer rests on it: a video plays, without its sound. */
  declare hovered: boolean;
  declare sounding: boolean;
  #sound?: HTMLAudioElement;
  #making = false; #since = ''; #before?: string;
  static styles = [base, deskStyles, modelFaceStyles, css`
    :host { position: absolute; display: block; cursor: grab; transition: opacity var(--duration-fast); }
    :host([away]) { opacity: .25; }
    .frame { position: relative; overflow: hidden; border-radius: var(--radius-16); background: var(--canvas-card); box-shadow: var(--shadow-direct); }
    :host(:hover) .frame { box-shadow: var(--shadow-direct-lit); }
    :host([picked]) .frame { box-shadow: var(--shadow-canvas-picked); }
    :host([near]) .frame { outline: 2px solid var(--lit); }
    .frame video { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; pointer-events: none; }
    .heard { position: absolute; inset: 0; display: flex; flex-direction: column; justify-content: flex-end; gap: 10px; padding: 14px 16px; background: linear-gradient(0deg, color-mix(in srgb, var(--tone) 16%, transparent), transparent 70%); }
    .heard p { flex: 1; min-height: 0; margin: 0; overflow: hidden; font-size: var(--font-size-15); line-height: 1.5; white-space: pre-line; mask-image: linear-gradient(var(--canvas-black) 60%, transparent); }
    .heard div { display: flex; align-items: center; gap: 12px; height: 42px; color: var(--tone); }
    .heard awiw-canvas-wave { flex: 1; }
    .heard button { flex: none; width: 38px; height: 38px; padding: 0; border: 0; border-radius: var(--radius-50pct); background: var(--tone); color: var(--canvas-on-stage); cursor: pointer; }
    .heard svg { width: 15px; height: 15px; }
    .slices { position: absolute; inset: 0; display: flex; gap: 2px; }
    .slices > * { flex: 1; width: 0; }
    .slices img { position: static; }
    .frame .also { inset: auto 10px 10px auto; width: 34%; height: auto; aspect-ratio: 2 / 3; border-radius: var(--radius-10); box-shadow: var(--shadow-canvas-float); }
    .frame img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; pointer-events: none; }
    .unfolding img { opacity: 0; }
    .deck { position: absolute; inset: 0; border-radius: var(--radius-16); background: var(--canvas-panel); box-shadow: var(--shadow-deck); transform: translate(7px, -5px) rotate(1.1deg); transition: transform var(--duration-base) var(--ease-out); }
    .deck.far { transform: translate(13px, -9px) rotate(2.1deg); }
    :host(:hover) .deck { transform: translate(12px, -8px) rotate(2.2deg); }
    :host(:hover) .deck.far { transform: translate(23px, -14px) rotate(4.2deg); }
    .pile { position: relative; }
    .hint { position: absolute; inset: 0; display: flex; align-items: flex-end; padding: 16px; overflow: hidden; color: var(--canvas-soft); font-size: var(--font-size-15); line-height: 1.45; }
    .planned { position: absolute; inset: 0; padding: 20px 18px; overflow: hidden; font-size: var(--font-size-direct-words); font-weight: var(--weight-medium); line-height: 1.45; text-wrap: balance; word-break: keep-all; overflow-wrap: anywhere; } .planned .line { margin-top: 12px; color: var(--canvas-voice); font-weight: var(--weight-bold); }
    .clock { position: absolute; left: 16px; bottom: 8px; font-size: var(--font-size-direct-clock); font-weight: var(--weight-bold); letter-spacing: -.03em; font-variant-numeric: tabular-nums; text-shadow: var(--shadow-direct-clock); } .clock small { display: block; font-size: var(--font-size-13); font-weight: var(--weight-medium); letter-spacing: 0; }
    .note { display: block; width: 100%; height: 100%; padding: 16px 18px; border: 0; outline: none; resize: none; background: transparent; color: inherit; font: inherit; font-size: var(--font-size-15); line-height: 1.55; scrollbar-width: thin; }
    .about { margin-top: 4px; padding: 0 3px; color: var(--canvas-soft); font-size: var(--font-size-13); line-height: 1.4; }
    .foot { display: flex; align-items: center; gap: 8px; padding: 10px 3px 0; font-size: var(--font-size-15); font-weight: var(--weight-medium); }
    .foot .cut { flex: 1; }
    .bad, .old { margin-top: 4px; font-size: var(--font-size-13); }
    .bad { color: var(--canvas-bad); }
    .why { margin-top: 4px; color: var(--canvas-warm); font-size: var(--font-size-13); line-height: 1.4; }
    .askew { box-shadow: var(--shadow-canvas-askew); transform: rotate(-1.4deg); } .frame { transition: box-shadow var(--duration-fast), transform var(--duration-slow) var(--ease-out); }
    .play { position: absolute; left: calc(50% - 32px); top: calc(50% - 32px); display: grid; place-items: center; width: 64px; height: 64px; padding: 0; border: 0; border-radius: var(--radius-50pct); background: var(--canvas-accent); color: var(--canvas-on-accent); cursor: pointer; transition: transform var(--duration-fast); } .play:hover { transform: scale(1.08); } .play svg { width: 24px; height: 24px; }
    .old { display: flex; align-items: center; gap: 8px; color: var(--canvas-warm); white-space: nowrap; }
    .old button { padding: 3px 11px; border: 0; border-radius: var(--radius-pill); background: color-mix(in srgb, var(--canvas-warm) 15%, transparent); color: inherit; font-weight: var(--weight-medium); cursor: pointer; }
    .old button:hover { background: var(--canvas-warm); color: var(--canvas-on-stage); }
    .port { position: absolute; z-index: var(--layer-canvas-2); top: 45%; right: -17px; width: 34px; height: 34px; padding: 0; border: 0; border-radius: var(--radius-50pct); background: var(--canvas-panel); box-shadow: var(--shadow-canvas-line); font-size: var(--font-size-18); line-height: 1; opacity: 0; cursor: crosshair; transition: opacity var(--duration-fast), scale var(--duration-fast), background var(--duration-fast); }
    .port.in { right: auto; left: -17px; }
    :host(:hover) .port, .port:focus-visible { opacity: 1; }
    .port:hover { scale: 1.18; background: var(--canvas-accent); color: var(--canvas-on-accent); }
    @container style(--motion:reduced) { :host, .frame, .deck, .port { transition: none; } }
  `];
  constructor() { super(); this.hovered = this.sounding = false; this.addEventListener('pointerenter', () => { this.hovered = true; }); this.addEventListener('pointerleave', () => { this.hovered = false; }); }
  disconnectedCallback() { super.disconnectedCallback(); this.#sound?.pause(); }
  willUpdate() {
    const { desk, card } = this, making = desk.view.working(card), { active } = desk.board!.state || {};
    if (making && !this.#making) this.#before = desk.board!.shown?.[card.id];
    if (this.#making && !making && desk.view.made(card) && this.#before !== desk.board!.shown?.[card.id] && !motionReduced() && !isSound(card) && card.kind !== 'character') { this.unfolding = true; setTimeout(() => { this.unfolding = false; }, 8000); }
    this.#making = making;
    if (making) this.#since = active?.nodeId === card.id ? active.startedAt : '';
  }
  #seen = (event: Event) => {
    const picture = event.target as HTMLImageElement, key = this.desk.media(this.card)?.key;
    if (key) this.desk.strands.learn(key, picture);
    // (A video's picture is a small one: only its shape is learned from it.)
    if (this.card.kind !== 'video' || !this.card.size && !this.desk.media(this.card)?.size) this.desk.sized(this.card, [picture.naturalWidth, picture.naturalHeight]);
    if (this.unfolding) void this.renderRoot.querySelector<CanvasWeave>('awiw-canvas-weave')?.unfold(picture).then(() => { this.unfolding = false; });
  };
  #listen = (event: Event) => {
    event.stopPropagation(); const { url } = this.desk.media(this.card)!;
    if (!this.#sound?.src.endsWith(url)) { this.#sound?.pause(); this.#sound = new Audio(url); for (const name of ['play', 'pause', 'ended']) this.#sound.addEventListener(name, () => { this.sounding = !this.#sound!.paused; }); }
    if (this.#sound!.paused) void this.#sound!.play().catch(() => {}); else this.#sound!.pause();
  };
  /** What it shows: a picture, a video that plays under the pointer, a sound with its words, or the cuts still to be joined. */
  #shows(shown: Shown | null, busy: boolean) {
    const { desk, card } = this, { prompt = '', lyrics = '' } = card.settings || {}, kind = kindOf(card), hint = kind === 'song' ? lyrics || prompt : prompt;
    if (isSound(card) && shown) return html`<div class="heard" style="--tone:var(--canvas-${kind})"><p>${hint}</p><div><button type="button" aria-label=${say(this.sounding ? 'pause' : 'play')} @pointerdown=${(event: Event) => event.stopPropagation()} @click=${this.#listen}>${this.sounding ? ICON.pause : ICON.play}</button><awiw-canvas-wave .shown=${shown} .count=${64}></awiw-canvas-wave></div></div>`;
    if (shown) return html`<img src=${(this.small || shown.kind === 'video') && shown.thumb || shown.url} alt=${nameOf(desk, card)} decoding="async" draggable="false" @load=${this.#seen}>${shown.kind === 'video' && this.hovered && !busy && !this.unfolding ? html`<video src=${shown.url} muted autoplay loop playsinline .muted=${true}></video>` : ''}${kind === 'person' && picturesOf(desk, card).body ? html`<img class="also" src=${picturesOf(desk, card).body!} alt="" draggable="false">` : ''}`;
    if (busy) return '';
    const cuts = kind === 'join' ? materials(desk.board!, card).filter(row => row.role === 'clip') : [];
    const own = this.#planned(); if (own) return own;
    return cuts.length ? html`<div class="slices">${cuts.map(row => { const { thumb } = desk.media(row.card) || {}; return thumb ? html`<img src=${thumb} alt="" draggable="false">` : html`<i></i>`; })}</div>` : html`<span class="hint">${hint || say('ask.' + kind)}</span>`;
  }
  /** A card of a short, before it is made: the person's own words for it, as long as the card holds what was written from them. */
  #planned() {
    const { desk, card } = this, { short } = desk.board!; if (!short?.laid) return '';
    if (card.id === short.film && !materials(desk.board!, card).some(row => desk.media(row.card))) return html`<span class="hint">${shortWords('filmHere')}</span>`;
    if (!card.settings?.prompt || short.written?.[card.id] !== card.settings.prompt) return '';
    const id = Object.keys(short.cards || {}).find(key => short.cards![key] === card.id), cut = short.cuts.find(row => row.id === id), said = cut?.what || short.materials.find(row => row.id === id)?.tell;
    return said ? html`<div class="planned"><p>${said}</p>${cut?.line ? html`<p class="line">“${cut.line}”</p>` : ''}</div>` : '';
  }
  #again = () => { const { desk, card } = this; desk.go((async () => { for (const id of onwards(desk.board!, card.id)) { const next = desk.view.card(id); if (next) await desk.makeByHand(next); } })()); };
  /** Words kept beside the cards, for the person alone: nothing is made of them. */
  #note() {
    const { desk, card } = this;
    return html`<div class="frame" style="aspect-ratio:${(1 / desk.shape(card)).toFixed(4)}"><textarea class="note" spellcheck="false" aria-label=${nameOf(desk, card)} .value=${live(card.text || '')} @input=${(event: Event) => { card.text = (event.target as HTMLTextAreaElement).value; desk.boards.touch(); }}></textarea></div>
      <div class="foot"><span class="cut" data-name>${nameOf(desk, card)}</span></div>`;
  }
  render() {
    if (this.card.kind === 'text') return this.#note();
    const { desk, card } = this, shown = desk.media(card), busy = desk.view.working(card), note = desk.board!.short?.notes?.[card.id], own = desk.view.result(card), count = desk.board!.takes?.[card.id]?.length || 0, model = modelIn(desk, card), holds = desk.view.holds(card), weave = busy || this.unfolding || !shown && !(kindOf(card) === 'join' && materials(desk.board!, card).length);
    return html`<div class="pile">${count > 2 ? html`<i class="deck far"></i>` : ''}${count > 1 ? html`<i class="deck"></i>` : ''}
        <div class="frame ${this.unfolding ? 'unfolding' : ''} ${note && busy ? 'askew' : ''}" style="aspect-ratio:${(1 / desk.shape(card)).toFixed(4)}">
          ${this.#shows(shown, busy)}
          ${weave ? html`<awiw-canvas-weave .desk=${desk} .card=${card} .since=${busy || this.unfolding ? this.#since : ''} .usual=${desk.view.usualSeconds(card)} .words=${busy || this.unfolding ? weavesWords(desk, card) : ''}></awiw-canvas-weave>` : ''}
          ${desk.board!.short?.film === card.id && shown && !busy ? html`<button type="button" class="play" aria-label=${shortWords('play')} title=${shortWords('play')} @pointerdown=${(event: Event) => event.stopPropagation()} @click=${(event: Event) => { event.stopPropagation(); desk.playing = card.id; desk.paint(); }}>${ICON.play}</button>` : ''}
          ${busy ? html`<span class="clock">${this.#since ? html`<awiw-canvas-since .from=${this.#since}></awiw-canvas-since>${own?.doing ? html`<small>${say('doing.' + own.doing)}</small>` : ''}` : html`<small>${say('waits')}</small>`}</span>` : ''}</div></div>
      <div class="foot">${holds || kindOf(card) === 'join' || !model.choice ? '' : modelDot(model.choice)}<span class="cut" data-name>${nameOf(desk, card)}</span></div>${card.intent ? html`<div class="about">${card.intent}</div>` : ''}
      ${own?.status === 'failed' ? html`<div class="bad">${own.error}</div>` : note && (busy || note.takeId === desk.board!.shown?.[card.id]) ? html`<div class="why">${note.why}${busy ? html` — ${shortWords('offAgain')}` : ''}</div>` : !busy && outOfDate(desk, card) ? html`<div class="old">${say('stale')}<button type="button" @click=${this.#again}>${say('staleAgain')}</button></div>` : ''}
      ${holds || !(kindOf(card) in DIRECT_ROLES) ? '' : html`<button type="button" class="port in" data-port="in" aria-label=${tr('addInput')}>+</button>`}<button type="button" class="port" data-port="out" aria-label=${tr('addNext')}>+</button>`;
  }
}
customElements.define('awiw-canvas-direct-card', DirectCard);
declare global { interface HTMLElementTagNameMap { 'awiw-canvas-direct-card': DirectCard } }
