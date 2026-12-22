// Before there is a film: the start of a short, as steps the person goes through. The request; the story the AI wrote of it; what the
// story needs (who, where, with what), read from its cut list and thing table and changed by saying so; then the place in three looks,
// one chosen. Only here does the work wait for the person: after that the cuts are made to the end.
import { css, html } from 'lit';
import type { PropertyValues } from 'lit';
import { keyed } from 'lit/directives/keyed.js';
import type { Card } from '../../data/director-types.ts';
import { base, emit, motionReduced } from '../../parts/base.ts';
import { alike, lookCards, placeOf, storyOf } from './film-rules.ts';
import type { Item, Phase } from './film-rules.ts';
import { FilmPage, filmStyles, sayLine, since } from './film-parts.ts';
import { lookLetter } from './talk.ts';
import { tr } from './words.ts';

const LEAVES = 230, LOOKS = 3;
/** The picture that was chosen, and where it stood: the film grows out of it. */
export type Chosen = { left: number; top: number; width: number; height: number; url: string };

export class FilmSteps extends FilmPage {
  static properties = { phase: {}, changing: { state: true }, thing: { state: true }, seconds: { state: true } };
  declare phase: Phase;
  /** The story is being answered with what should be different. */
  declare changing: boolean;
  /** The thing whose change is being written. */
  declare thing: string;
  declare seconds: number;
  #changes: { name: string; text: string }[] = [];
  /** What the person said last, shown while the AI writes again. */
  #said = '';
  #leaving = false;
  static styles = [base, filmStyles, css`
    :host { position: absolute; inset: 0; display: flex; padding: 60px clamp(28px, 6vw, 140px) 90px; overflow: auto; background: radial-gradient(1200px 700px at 50% 42%, color-mix(in srgb, var(--film-amber) 7%, transparent), transparent 70%), var(--film-ground); }
    .page { width: min(1080px, 100%); margin: auto; }
    .page > * { animation: rise .7s var(--ease-out) both; }
    .page > :nth-child(2) { animation-delay: .07s; } .page > :nth-child(3) { animation-delay: .14s; } .page > :nth-child(4) { animation-delay: .21s; } .page > :nth-child(n+5) { animation-delay: .28s; }
    .page > .shine { animation: rise .7s var(--ease-out) both, shine 2.6s linear infinite; }
    .page.leaving { animation: leave .23s ease-in both; }
    h2 { font-size: var(--font-size-film-head); font-weight: var(--weight-bold); letter-spacing: -.03em; line-height: 1.15; overflow-wrap: anywhere; }
    .step { margin-bottom: 16px; color: var(--film-amber); font-size: var(--font-size-15); letter-spacing: .14em; text-transform: uppercase; }
    .sub { max-width: 760px; margin-top: 18px; color: var(--film-dim); font-size: var(--font-size-18); line-height: 1.7; }
    .now { color: var(--film-soft); }
    .story { max-width: 920px; margin-top: 26px; color: color-mix(in srgb, var(--film-ink) 86%, transparent); font-size: var(--font-size-film-story); line-height: 1.75; white-space: pre-line; user-select: text; }
    .page > .say { max-width: 920px; height: 64px; margin-top: 34px; padding: 0 12px 0 28px; }
    .say input { font-size: var(--font-size-20); } .say button { width: 44px; height: 44px; }
    .lengths { display: flex; align-items: center; gap: 10px; margin-top: 22px; font-size: var(--font-size-16); }
    .lengths span { margin-right: 10px; }
    .lengths button { padding: 9px 18px; border-radius: var(--radius-pill); background: var(--film-field); color: var(--film-dim); } .lengths button:hover { background: var(--film-field-lit); }
    .lengths button[aria-pressed=true] { background: var(--film-ink); color: var(--film-on-ink); }
    awiw-film-ai { margin-top: 22px; }
    .pills { margin-top: 38px; } .pill { padding: 14px 26px; font-size: var(--font-size-film-text); }
    details { max-width: 920px; margin-top: 26px; color: var(--film-dim); font-size: var(--font-size-16); }
    summary { width: max-content; padding: 4px 0; list-style: none; cursor: pointer; } summary::after { content: ' ＋'; } [open] summary::after { content: ' －'; } summary:hover { color: var(--film-ink); }
    ol { margin: 12px 0 0; padding-left: 1.4em; color: var(--film-read); font-size: var(--font-size-film-text); line-height: 1.8; user-select: text; }
    .needs { width: min(1280px, 100%); }
    .line { display: grid; grid-template-columns: 150px 1fr; gap: 10px 24px; padding: 16px 0; } .line + .line { border-top: 1px solid var(--film-hair); }
    .line > span { padding-top: 15px; color: var(--film-amber); font-size: var(--font-size-15); letter-spacing: .04em; }
    .thing { display: flex; align-items: baseline; gap: 20px; width: calc(100% + 32px); margin: 0 -16px; padding: 10px 16px; border-radius: var(--radius-14); text-align: left; transition: background var(--duration-fast); }
    .thing:hover { background: var(--film-field); }
    .thing b { flex: none; min-width: 150px; font-size: var(--font-size-20); white-space: nowrap; }
    .thing span { display: -webkit-box; flex: 1; min-width: 0; overflow: hidden; -webkit-box-orient: vertical; -webkit-line-clamp: 2; color: var(--film-read); font-size: var(--font-size-film-text); line-height: 1.65; }
    .thing::after { content: '✎'; color: var(--film-dim); font-size: var(--font-size-15); opacity: 0; } .thing:hover::after { opacity: 1; }
    .person { align-items: center; } .person b { min-width: 92px; } .person img { width: 44px; height: 44px; margin: -6px -6px -6px 0; border-radius: var(--radius-50pct); object-fit: cover; object-position: top; }
    .edit { display: flex; align-items: center; gap: 18px; margin-top: 10px; } .edit b { color: var(--film-amber); font-size: var(--font-size-film-name); white-space: nowrap; } .edit .say { flex: 1; max-width: 920px; }
    .changes { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 16px; }
    .changes span { display: inline-flex; align-items: center; gap: 10px; padding: 8px 8px 8px 16px; border-radius: var(--radius-pill); background: color-mix(in srgb, var(--film-amber) 14%, transparent); color: var(--film-amber); font-size: var(--font-size-15); }
    .changes button { width: 24px; height: 24px; border-radius: var(--radius-50pct); font-size: var(--font-size-16); line-height: 1; } .changes button:hover { background: var(--film-field-lit); }
    .needs .pills { align-items: center; margin-top: 30px; } small { flex-basis: 100%; margin-top: 12px; color: var(--film-dim); font-size: var(--font-size-15); line-height: 1.7; }
    .looks { display: flex; gap: 22px; margin-top: 34px; }
    .looks button { position: relative; flex: 0 1 300px; max-height: min(58vh, 640px); aspect-ratio: 9 / 16; overflow: hidden; border-radius: var(--radius-16); background: var(--film-frame); transition: transform var(--duration-slow) var(--ease-out), box-shadow var(--duration-slow), opacity var(--duration-slow); }
    .looks img { display: block; width: 100%; height: 100%; object-fit: cover; }
    .looks b { position: absolute; left: 16px; top: 14px; font-size: var(--font-size-20); text-shadow: var(--shadow-film-words); }
    .looks:hover button:enabled:not(:hover) { opacity: .55; } .looks button:enabled:hover { transform: translateY(-8px) scale(1.02); box-shadow: var(--shadow-film-lifted); }
    .looks button:disabled { cursor: default; }
    .looks .coming { background: linear-gradient(110deg, var(--film-frame) 40%, var(--film-field-lit) 50%, var(--film-frame) 60%) 0 0 / 220% 100%; animation: shine 2.2s linear infinite; }
    @media (max-height: 800px) {
      :host { padding-top: 30px; padding-bottom: 70px; } h2 { font-size: var(--font-size-film-head-short); } .story { margin-top: 16px; font-size: var(--font-size-film-name); } .line { padding: 12px 0; }
      .looks { margin-top: 22px; } .looks button { max-height: 50vh; } .pills, .page > .say { margin-top: 22px; }
    }
    @keyframes leave { to { transform: translateY(-14px); opacity: 0; } }
  `];
  constructor() { super(); this.changing = false; this.thing = ''; this.seconds = 30; }

  /** The step before goes out first; then the next one comes in. */
  protected shouldUpdate(changed?: PropertyValues) {
    const page = this.renderRoot.querySelector('.page');
    if (this.#leaving) return false;
    if (!changed?.get('phase') || !page || motionReduced()) return true;
    this.#leaving = true; page.classList.add('leaving');
    setTimeout(() => { this.#leaving = false; this.requestUpdate(); }, LEAVES);
    return false;
  }
  #focused = '';
  protected updated() { const now = [this.phase, this.changing, this.thing].join(); if (now === this.#focused) return; this.#focused = now; this.renderRoot.querySelector<HTMLInputElement>('.edit input, .page > .say input')?.focus(); }

  #say = (words: string) => { this.changing = false; this.#said = words; this.desk.go(this.desk.talk.ask(words)); };
  #sendChanges() {
    const list = this.#changes.map(row => `${row.name}: ${row.text}`).join(' / ');
    this.#changes = []; this.thing = ''; this.#said = list; this.desk.go(this.desk.talk.ask(tr('filmChangesText', { list })));
  }
  #choose(event: MouseEvent, card: Card) {
    const { left, top, width, height } = (event.currentTarget as HTMLElement).getBoundingClientRect();
    emit<Chosen>(this, 'film-chosen', { left, top, width, height, url: this.desk.media(card)!.url }); this.desk.go(this.desk.talk.chooseLook(card));
  }

  #ask() {
    const { desk } = this;
    return html`<h2>${tr('filmAskTitle')}</h2>${sayLine(tr('filmAskHint'), words => desk.go(desk.talk.startShort(words, this.seconds)))}
      <div class="lengths"><span>${tr('filmPresetShorts')}</span>${[30, 45, 60].map(n => html`<button type="button" aria-pressed=${n === this.seconds} @click=${() => { this.seconds = n; }}>${tr('filmSeconds', { n })}</button>`)}</div><awiw-film-ai below .desk=${desk}></awiw-film-ai>`;
  }
  #writing() {
    const again = this.desk.board!.nodes.length > 0, ask = this.desk.boards.asks.running[0];
    return html`<h2 class="shine">${tr(ask?.status === 'checking' ? 'filmChecking' : again ? 'filmRewriting' : 'filmWriting')}</h2><p class="sub">${again ? this.#said : ask?.text || ''}</p>`;
  }
  #story() {
    const { title, cuts, seconds } = storyOf(this.desk);
    return html`<p class="step">${tr('filmStepStory')}</p><h2>${title?.title || this.desk.board!.name}</h2><p class="story">${title?.text || ''}</p>
      ${cuts.length ? html`<details><summary>${tr('filmCuts', { n: cuts.length })}${seconds ? ' · ' + tr('filmAbout', { n: seconds }) : ''}</summary><ol>${cuts.map(cut => html`<li>${cut.text}</li>`)}</ol></details>` : ''}
      ${this.changing ? sayLine(tr('filmStoryChange'), this.#say) : html`<div class="pills"><button type="button" class="pill go" @click=${() => emit(this, 'film-materials', true)}>${tr('filmStoryOk')}</button><button type="button" class="pill" @click=${() => { this.changing = true; }}>${tr('filmStoryNo')}</button></div>`}`;
  }
  #materials() {
    const { desk } = this, { people, who, where, things, direction } = storyOf(desk), faces = new Set<string>();
    const thing = ({ name, short, text }: Item, face?: string) => html`<button type="button" class="thing ${face === undefined ? '' : 'person'}" title=${text} @click=${() => { this.thing = name || short.slice(0, 24); }}>${face ? html`<img src=${face} alt="">` : ''}${name ? html`<b>${name}</b>` : ''}${short ? html`<span>${short}</span>` : ''}</button>`;
    // (A face is shown once, by the first line about its person.)
    const person = (item: Item, at: number) => { const card = people.find(row => alike(row.title, item.name)) || (people.length === 1 && !at ? people[0] : null), face = card && desk.media(card), url = face ? face.thumb || face.url : ''; if (!url || faces.has(url)) return thing(item); faces.add(url); return thing(item, url); };
    const line = (label: string, rows: unknown[]) => rows.length ? html`<div class="line"><span>${label}</span><div>${rows}</div></div>` : '';
    return html`<p class="step">${tr('filmStepMaterials')}</p>
      ${line(tr('filmWho', { n: people.length }), who.length ? who.map(person) : people.map(card => { const face = desk.media(card); return thing({ name: card.title, short: '', text: '' }, face?.thumb || face?.url || ''); }))}
      ${line(tr('filmWhere'), where.map(item => thing(item)))}${line(tr('filmWith', { n: things.length }), things.map(item => thing(item)))}
      ${this.thing ? html`<div class="edit"><b>${this.thing}</b>${sayLine(tr('filmThingHow'), text => { this.#changes.push({ name: this.thing, text }); this.thing = ''; })}</div>` : ''}
      ${this.#changes.length ? html`<div class="changes">${this.#changes.map((row, at) => html`<span>${row.name}: ${row.text}<button type="button" aria-label="x" @click=${() => { this.#changes.splice(at, 1); this.requestUpdate(); }}>×</button></span>`)}</div>` : ''}
      <div class="pills">${this.#changes.length ? html`<button type="button" class="pill go" @click=${() => this.#sendChanges()}>${tr('filmSendChanges', { n: this.#changes.length })}</button>`
        : html`<button type="button" class="pill go" @click=${() => { emit(this, 'film-materials', false); if (direction) desk.go(desk.talk.approve(direction)); }}>${tr('filmMaterialsOk')}</button>`}
        <button type="button" class="pill" @click=${() => { this.thing = ''; emit(this, 'film-materials', false); }}>${tr('filmBackStory')}</button><small>${tr('filmMaterialsHint')}</small></div>`;
  }
  /** One place at a time: the first that still has more than one look, or the one being drawn. */
  #looks(choosing: boolean) {
    const { desk } = this, all = choosing ? desk.talk.looks() : lookCards(desk).filter(card => desk.media(card)), places = [...new Set(all.map(placeOf))].filter(name => !choosing || all.filter(card => placeOf(card) === name).length > 1), place = choosing ? places[0] : places.at(-1), rows = all.filter(card => placeOf(card) === place), now = this.doing;
    return html`<p class="step">${tr('filmStepMaterials')}</p><h2 class=${choosing ? '' : 'shine'}>${choosing ? place ? tr('filmLooksTitleOf', { t: place }) : tr('filmLooksTitle') : tr('filmDrawing')}</h2>
      <div class="looks">${rows.map(card => html`<button type="button" ?disabled=${!choosing} @click=${(event: MouseEvent) => this.#choose(event, card)}><img src=${desk.media(card)!.url} alt=""><b>${lookLetter(card)}</b></button>`)}${choosing ? '' : Array.from({ length: Math.max(0, LOOKS - rows.length) }, () => html`<button type="button" class="coming" disabled></button>`)}</div>
      <p class="sub">${tr(choosing ? 'filmLooksSub' : 'filmDrawingSub')}</p>${choosing ? sayLine(tr('filmLooksHint'), this.#say) : now?.text ? html`<p class="sub now">${now.text}${since(now.since)}</p>` : ''}`;
  }
  #idle() {
    const last = [...this.desk.boards.asks.items].sort((a, b) => a.at.localeCompare(b.at)).at(-1);
    return html`<p class="step">AI</p><p class="story">${last?.say || last?.error || tr('filmIdle')}</p>${sayLine(tr('filmReply'), this.#say)}`;
  }
  render() {
    const { phase } = this;
    if (phase === 'wait' || phase === 'film') return '';
    return keyed(phase, html`<div class="page ${phase === 'materials' ? 'needs' : ''}">${phase === 'ask' ? this.#ask() : phase === 'writing' ? this.#writing() : phase === 'story' ? this.#story() : phase === 'materials' ? this.#materials() : phase === 'idle' ? this.#idle() : this.#looks(phase === 'looks')}</div>`);
  }
}
customElements.define('awiw-film-steps', FilmSteps);
