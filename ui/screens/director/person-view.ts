// An opened person: the faces to choose from, the characters kept in the app, or the one chosen, with the body made for them. And
// what stands beside it. Whoever is chosen here is used at once, needs no name and is not kept among the characters.
import { css, html } from 'lit';
import { repeat } from 'lit/directives/repeat.js';
import type { Card, Take } from '../../data/director-types.ts';
import { assetUrl, shownTake, takeShown, voiceUrl } from '../../data/director-board.ts';
import type { Person } from '../../data/director-board.ts';
import { BUILDS, faceAndBody } from '../../../shared/canvas-direct-person.js';
import { base, emit, motionReduced } from '../../parts/base.ts';
import { modelDot, modelFaceStyles } from '../../parts/model-chooser/chooser.ts';
import { modelIn, say, stopping, weavesWords } from './direct.ts';
import type { Desk } from './desk.ts';
import { sideStyles } from './open-card-styles.ts';
import { DeskPart, deskStyles } from './part.ts';
import type { CanvasWeave } from './weave.ts';
import './weave.ts';

export type Tab = 'new' | 'mine';
const takesOf = (desk: Desk, card: Card) => desk.board!.takes?.[card.id] || [];
const bodyKey = (take: Take, build: string) => `${take.id}/${build}/${take.bodies?.[build]?.promptId}`;
/** The faces just made, still to choose from. */
export const facesOf = (desk: Desk, card: Card) => takesOf(desk, card).filter(take => take.fresh);
/** A body is being made for the face shown, not new faces. */
export const shaping = (desk: Desk, card: Card) => desk.view.working(card) ? desk.view.result(card)?.build || '' : '';
/** Which pictures of one person are shown: the face, and the body beside it. */
export function picturesOf(desk: Desk, card: Card, take = shownTake(desk.board!, card.id)): { face?: string; body?: string } {
  if (card.characterId) { const { face, body } = faceAndBody(card.pictures); return { face: face && assetUrl(face.assetId), body: body && assetUrl(body.assetId) }; }
  const body = take?.build ? take.bodies?.[take.build] : undefined;
  return take ? { face: takeShown(desk.board!, take).url, body: body && takeShown(desk.board!, { ...take, ...body, fileId: undefined }).url } : {};
}
/** What the big frame holds now. */
export const personShows = (desk: Desk, card: Card, tab: Tab) => card.characterId ? 'one' : facesOf(desk, card).length || desk.view.working(card) && !shaping(desk, card) ? 'faces' : shownTake(desk.board!, card.id) ? 'one' : tab === 'mine' ? 'mine' : 'ask';
export const twoOf = (desk: Desk, card: Card, tab: Tab) => personShows(desk, card, tab) === 'one' && Boolean(picturesOf(desk, card).body || shaping(desk, card));

export class PersonView extends DeskPart {
  static properties = { card: { attribute: false }, take: { attribute: false }, tab: {}, people: { attribute: false } };
  declare card: Card;
  declare take: Take | null;
  declare tab: Tab;
  /** The characters kept in the app; null while they are read. */
  declare people: Person[] | null;
  static styles = [base, deskStyles, css`
    :host { position: absolute; inset: 0; }
    .faces { position: absolute; inset: 0; display: grid; grid-template-columns: 1fr 1fr; grid-auto-rows: calc(50% - 1px); gap: 2px; overflow: auto; scrollbar-width: none; }
    .faces button { position: relative; padding: 0; overflow: hidden; border: 0; background: none; cursor: pointer; }
    img { display: block; width: 100%; height: 100%; object-fit: cover; object-position: 50% 20%; }
    .faces img { transition: scale .5s var(--ease-out), opacity .25s; animation: come .6s var(--ease-out); }
    .faces:hover img { opacity: .45; }
    .faces button:is(:hover, :focus-visible) img { opacity: 1; scale: 1.05; }
    .faces b { position: absolute; left: var(--u); bottom: calc(var(--u) * .8); font-size: var(--font-size-open-text); font-weight: var(--weight-medium); text-shadow: var(--shadow-open-clock); }
    .comes > img { visibility: hidden; }
    .pair > span { position: relative; min-height: 0; overflow: hidden; }
    .pair { position: absolute; inset: 0; display: grid; grid-template-columns: 1fr 1fr; gap: 2px; }
    .pair.one { grid-template-columns: 1fr; }
    .glow { position: absolute; inset: 0; background: radial-gradient(60% 45% at 50% 100%, color-mix(in srgb, var(--canvas-warm) 26%, transparent), transparent); }
    .ask { position: absolute; left: calc(var(--u) * 1.6); right: calc(var(--u) * 1.6); bottom: calc(var(--u) * 1.5); font-size: var(--font-size-open-ask); font-weight: var(--weight-medium); line-height: 1.3; }
    @keyframes come { from { opacity: 0; } }
    @container style(--motion:reduced) { .faces img { transition: none; animation: none; } }
  `];
  /** The pictures seen so far, and those just made that are drawn out of the strands. */
  #seen: Set<string> | null = null; #of = ''; readonly #comes = new Set<string>();
  constructor() { super(); this.take = null; this.people = null; this.tab = 'new'; }
  willUpdate() {
    const { desk, card } = this, made = takesOf(desk, card).flatMap(take => [take.id, ...Object.keys(take.bodies || {}).map(build => bodyKey(take, build))]);
    if (this.#of !== card.id) { this.#of = card.id; this.#seen = null; this.#comes.clear(); }
    if (this.#seen && !motionReduced()) for (const key of made) if (!this.#seen.has(key)) this.#comes.add(key);
    this.#seen = new Set(made);
  }
  #picture(key: string, url: string, alt = '') {
    const comes = this.#comes.has(key), done = () => { this.#comes.delete(key); this.requestUpdate(); };
    return html`<img src=${url} alt=${alt} draggable="false" @error=${done} @load=${(event: Event) => { const picture = event.target as HTMLImageElement; if (comes) void picture.parentElement!.querySelector<CanvasWeave>('awiw-canvas-weave')?.unfold(picture).then(done); }}>${comes ? html`<awiw-canvas-weave apart .desk=${this.desk} .card=${this.card} .words=${weavesWords(this.desk, this.card)}></awiw-canvas-weave>` : ''}`;
  }
  protected get live() { return Boolean(this.desk.board && this.desk.view.card(this.card.id)); }
  render() {
    const { desk, card, take } = this, what = take ? 'one' : personShows(desk, card, this.tab);
    if (what === 'faces') { const faces = facesOf(desk, card); return faces.length ? html`<div class="faces">${repeat(faces, row => row.id, (row, at) => html`<button type="button" class=${this.#comes.has(row.id) ? 'comes' : ''} aria-label=${say('faceThis', { n: at + 1 })} title=${say('faceThis', { n: at + 1 })} @click=${() => emit(this, 'face', row)}>${this.#picture(row.id, takeShown(desk.board!, row).url)}</button>`)}</div>` : ''; }
    if (what === 'mine') return this.people?.length ? html`<div class="faces">${this.people.map(row => { const face = faceAndBody(row.pictures).face || row.pictures[0]; return html`<button type="button" aria-label=${row.name} @click=${() => emit(this, 'character', row)}><img src=${assetUrl(face.assetId)} alt="" loading="lazy" draggable="false"><b>${row.name}</b></button>`; })}</div>` : html`<div class="glow"></div><p class="ask">${this.people ? say('mineNone') : ''}</p>`;
    if (what === 'ask') return html`<div class="glow"></div><p class="ask">${say('ask.person')}</p>`;
    const { face, body } = picturesOf(desk, card, take || undefined), two = Boolean(body || !take && shaping(desk, card)), own = take || shownTake(desk.board!, card.id), key = own?.build ? bodyKey(own, own.build) : 'body';
    return html`<div class="pair ${two ? '' : 'one'}"><img src=${face || ''} alt=${card.title} draggable="false">${body ? html`<span class=${this.#comes.has(key) ? 'comes' : ''}>${this.#picture(key, body)}</span>` : ''}</div>`;
  }
}
customElements.define('awiw-canvas-person-view', PersonView);

export class PersonSide extends DeskPart {
  static properties = { card: { attribute: false }, tab: {}, sounding: { state: true } };
  declare card: Card;
  declare tab: Tab;
  declare sounding: boolean;
  static styles = [base, deskStyles, modelFaceStyles, sideStyles, css`
    :host { display: flex; flex-direction: column; gap: calc(var(--u) * 1.3); font-size: var(--font-size-open-small); line-height: 1.5; }
    :host > * { flex: none; }
    h2 { margin: 0; font-size: var(--font-size-open-title); font-weight: var(--weight-bold); letter-spacing: -.02em; line-height: 1.3; }
    .care > small { display: block; margin-bottom: calc(var(--u) * .4); }
    .voice { display: grid; grid-template-columns: 1fr auto; align-items: center; gap: 0 var(--u); height: calc(var(--u) * 2.6); color: var(--canvas-voice); }
    .voice b { color: var(--canvas-ink); font-weight: var(--weight-medium); }
    .voice:hover b { color: var(--canvas-accent); }
    .grow b { display: block; font-size: var(--font-size-open-text); font-weight: var(--weight-medium); }
    .grow { text-align: left; }
    .grow:hover b { color: var(--canvas-accent); }
  `];
  #voice?: HTMLAudioElement;
  constructor() { super(); this.sounding = false; }
  protected get live() { return Boolean(this.desk.board && this.desk.view.card(this.card.id)); }
  disconnectedCallback() { super.disconnectedCallback(); this.#voice?.pause(); }
  focusWords() { this.renderRoot.querySelector('textarea')?.focus({ preventScroll: true }); }
  #listen = () => {
    const url = voiceUrl(this.card.characterId!); if (!this.#voice || !this.#voice.src.endsWith(url)) { this.#voice?.pause(); this.#voice = new Audio(url); for (const name of ['play', 'pause', 'ended']) this.#voice.addEventListener(name, () => { this.sounding = !this.#voice!.paused; }); }
    if (this.#voice.paused) void this.#voice.play().catch(() => {}); else this.#voice.pause();
  };
  #build(build: string) {
    const { desk, card } = this, take = shownTake(desk.board!, card.id)!; if (desk.view.working(card)) return;
    if (!build || take.bodies?.[build]) desk.go(desk.boards.build(card.id, take.id, build || null)); else emit(this, 'make', { build });
  }
  render() {
    const { desk, card } = this, busy = desk.view.working(card), take = shownTake(desk.board!, card.id), what = personShows(desk, card, this.tab), why = stopping(desk, card), result = desk.view.result(card), model = modelIn(desk, card), being = shaping(desk, card);
    const words = html`<textarea aria-label=${say('words.person')} placeholder=${say('words.person')} spellcheck="false" .value=${card.settings?.prompt || ''} @input=${(event: Event) => desk.setValues(card, { prompt: (event.target as HTMLTextAreaElement).value })}></textarea>`;
    const engine = html`<button type="button" class="model" title=${say('chooseModel')} @click=${() => emit(this, 'model')}>${model.choice ? modelDot(model.choice) : ''}<span><b>${model.name || say('chooseModel')}</b><small>${[model.choice?.version, model.choice?.family].filter(Boolean).join(' · ') || (model.list ? '' : say('off'))}</small></span></button>`;
    const make = (label: string, cls = 'go') => html`<button type="button" class=${cls} ?disabled=${Boolean(why)} @click=${() => emit(this, 'make', {})}>${say(label)}</button>`, stop = html`<button type="button" class="go" @click=${() => desk.go(desk.boards.stopMaking(card.id))}>${say('stop')}</button>`, failed = result?.status === 'failed' ? html`<p class="why bad">${result.error}</p>` : '';
    const use = html`<button type="button" class="go" @click=${() => desk.addDirect('video', { card, side: 'out' })}>${say('personVideo')}</button><button type="button" class="quiet" @click=${() => desk.addDirect('image', { card, side: 'out' })}>${say('personPicture')}</button>`;
    if (what === 'faces') return html`<h2>${say('faceWho')}</h2><p class="calm">${say(busy ? 'faceComing' : 'faceChoose')}</p>${words}${engine}${failed}<div class="doing">${busy ? stop : html`${make('faceOthers')}${take ? html`<button type="button" class="quiet" @click=${() => desk.go(desk.boards.take(card.id, take.id))}>${say('faceKeep')}</button>` : ''}`}</div>`;
    const name = html`<input class="title" maxlength="120" aria-label=${say('name')} placeholder=${say('kind.person')} .value=${card.title} @change=${(event: Event) => desk.set(card, { title: (event.target as HTMLInputElement).value.trim() })}>`;
    if (card.characterId) return html`${name}<p class="calm">${say('mineIs')}</p>
      ${desk.boards.hasVoice(card.characterId) ? html`<div class="care"><small>${say('role.voice')}</small><button type="button" class="voice" @click=${this.#listen}><awiw-canvas-wave .shown=${{ kind: 'audio', url: voiceUrl(card.characterId), key: 'voice ' + card.characterId }} .count=${46}></awiw-canvas-wave><b>${say(this.sounding ? 'pause' : 'listen')}</b></button></div>` : ''}<div class="doing">${use}</div>`;
    if (!take) return html`${name}<div class="chips" role="tablist">${(['new', 'mine'] as Tab[]).map(tab => html`<button type="button" role="tab" aria-selected=${this.tab === tab} aria-pressed=${this.tab === tab} @click=${() => emit(this, 'tab', tab)}>${say('tab.' + tab)}</button>`)}</div>
      ${this.tab === 'mine' ? html`<p class="calm">${say('mineHint')}</p>` : html`${words}${engine}${failed}${why && card.settings?.prompt ? html`<p class="why">${why}</p>` : ''}<div class="doing">${make('faceMake')}</div>`}`;
    return html`${name}${words}
      <div class="care"><small>${say('part.body')}</small><div class="chips">${['', ...BUILDS].map(build => html`<button type="button" aria-pressed=${(being || take.build || '') === build} ?disabled=${busy} title=${say(build ? 'buildHint' : 'faceOnlyHint')} @click=${() => this.#build(build)}>${say(build ? 'build.' + build : 'faceOnly')}</button>`)}</div></div>
      ${failed}<div class="doing">${busy ? stop : html`${use}${make('faceOthers', 'quiet')}`}</div>
      ${busy ? '' : html`<button type="button" class="grow" @click=${() => emit(this, 'grow')}><b>${say('grow')}</b><small>${say('growHint')}</small></button>`}`;
  }
}
customElements.define('awiw-canvas-person-side', PersonSide);
declare global { interface HTMLElementTagNameMap { 'awiw-canvas-person-view': PersonView; 'awiw-canvas-person-side': PersonSide } }
