// The window that looks for models on Civitai: by name, address, AIR or hash, among everything there or what one creator has
// published, or among those chosen lately or starred on this PC. A model is shown once with its versions; pressing a version
// puts it into the pictures chosen above, pressing it again takes it out. A model the search does not show goes in by number.
import { LitElement, css, html, nothing } from 'lit';
import { live } from 'lit/directives/live.js';
import { findModels, setResourceFavorite, setResourceSelected } from '../../../data/civitai-studio.ts';
import type { DraftImage, ModelVersion } from '../../../data/civitai-studio-types.ts';
import { saveProfile, visitDomain } from '../../../data/civitai-settings.ts';
import { isAbort } from '../../../data/live.ts';
import { base } from '../../../parts/base.ts';
import { controls } from '../../../parts/controls.ts';
import { openRatings } from '../../../parts/civitai/ratings.ts';
import '../../../parts/dialog/dialog.ts';
import { tr } from '../text.ts';
import { cover, keepCover } from '../covers.ts';
import { carried, kindOf, modelName, modelsOf, modelUrl, safePreview, thumbUrl } from '../view.ts';

type Source = 'all' | 'mine' | 'recent' | 'favorites';
type Version = Pick<ModelVersion, 'id' | 'name'> & Partial<ModelVersion>;
/** What the window asks of the screen: the post's pictures, putting a version into some of them, taking one out, closing. */
export type FinderHost = { images(): DraftImage[]; put(version: Version, into: string[]): boolean; takeOut(versionId: number, from: string[]): void; close(): void };
const SOURCES: [Source, string][] = [['all', 'onAllCivitai'], ['mine', 'myModels'], ['recent', 'chosenLately'], ['favorites', 'starred']];
const PAUSE = 450;

export class StudioFinder extends LitElement {
  static properties = { open: { type: Boolean }, source: { state: true }, query: { state: true }, items: { state: true }, next: { state: true }, busy: { state: true },
    error: { state: true }, ratingsFirst: { state: true }, username: { state: true }, naming: { state: true }, sets: { state: true }, set: { state: true }, starring: { state: true } };
  declare open: boolean; declare source: Source; declare query: string; declare items: ModelVersion[]; declare next: string | null; declare busy: boolean;
  declare error: string; /** Which content ratings may be shown was never chosen. */ declare ratingsFirst: boolean; declare username: string; declare naming: boolean; declare starring: number;
  /** The pictures a pressed version goes into: groups to choose from, and the one chosen. */
  declare sets: { name: string; ids: string[] }[]; declare set: number;
  host!: FinderHost;
  private epoch = 0; private request: AbortController | null = null; private timer: ReturnType<typeof setTimeout> | undefined;
  private unwatch: (() => void) | null = null;

  constructor() { super(); Object.assign(this, { open: false, source: 'all', username: '', sets: [], set: 0 }); this.forget(); }

  static styles = [base, controls, css`
    :host { display: contents; }
    .to, .in { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 18px; font-size: var(--font-size-15); font-weight: var(--weight-medium); }
    .to { margin: -10px 0 20px; }
    .to > span, .in > span { color: var(--color-ink-subtle); font-weight: var(--weight-regular); }
    .to img { width: 34px; height: 34px; border-radius: var(--radius-6); object-fit: cover; }
    .to button, nav button { color: var(--color-ink-muted); transition: color var(--duration-fast); }
    .to button:hover, nav button:hover, .in button:hover { color: var(--color-ink); }
    .to button[aria-pressed=true] { color: var(--color-accent); }
    input { width: 100%; height: 50px; padding: 0 20px; border: 0; border-radius: var(--radius-12); outline: 0; background: var(--color-line); color: var(--color-ink); font: inherit; font-size: var(--font-size-18); transition: background var(--duration-fast); }
    input:is(:hover, :focus) { background: var(--color-line-strong); }
    input::placeholder { color: var(--color-ink-subtle); }
    input::-webkit-search-cancel-button { filter: invert(1); opacity: .5; }
    nav { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 24px; margin: 18px 0; font-size: var(--font-size-16); font-weight: var(--weight-medium); }
    nav button[aria-pressed=true] { color: var(--color-ink); }
    .in button { display: inline-flex; align-items: center; gap: 8px; color: var(--color-ink-muted); }
    .sd-face { position: relative; display: grid; place-items: center; width: 24px; height: 30px; border-radius: var(--radius-4); overflow: hidden; background: var(--color-line-strong); font-size: var(--font-size-13); } .sd-face img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
    .in small { margin-left: 5px; color: var(--color-ink-subtle); font-size: var(--font-size-13); }
    .results { display: grid; grid-template-columns: 1fr 1fr; gap: 24px 40px; align-content: start; height: clamp(260px, 100vh - 540px, 700px); margin-top: 24px; overflow: hidden auto; scrollbar-width: thin; }
    .say, .more, .number, .none { grid-column: 1 / -1; }
    .say { margin: 0; color: var(--color-ink-subtle); font-size: var(--font-size-14); font-weight: var(--weight-medium); }
    .say.is-busy::before { content: ''; display: inline-block; width: 9px; height: 9px; margin-right: 10px; border-radius: 50%; background: var(--color-accent); }
    .say button { margin-left: 14px; color: var(--color-ink-muted); }
    .bad { grid-column: 1 / -1; margin: 0; color: var(--color-board-bad); }
    article { display: grid; grid-template-columns: 88px minmax(0, 1fr); gap: 18px; }
    .cover { width: 88px; height: 110px; border-radius: var(--radius-7); overflow: hidden; background: var(--color-line); }
    .cover img { display: block; width: 100%; height: 100%; object-fit: cover; }
    h3 { display: flex; align-items: baseline; gap: 9px; margin: 0; font-size: var(--font-size-16); font-weight: var(--weight-medium); line-height: 1.35; overflow-wrap: anywhere; }
    .star { flex: none; color: var(--color-ink-subtle); font-size: var(--font-size-18); line-height: 1; }
    .star:hover { color: var(--color-ink); } .star[aria-pressed=true] { color: var(--color-accent); }
    article p { margin: 2px 0 0; color: var(--color-ink-subtle); font-size: var(--font-size-14); }
    .versions { display: flex; flex-wrap: wrap; align-items: center; gap: 7px; margin-top: 11px; }
    .pill { height: 31px; padding: 0 13px; border-radius: var(--radius-pill); background: var(--color-line-strong); font-size: var(--font-size-14); font-weight: var(--weight-medium); max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; transition: background var(--duration-fast), color var(--duration-fast); }
    .pill:hover { background: color-mix(in srgb, var(--color-ink) 22%, transparent); }
    .pill[aria-pressed=true] { background: var(--color-accent); color: var(--color-on-accent); }
    a { margin-left: 7px; color: var(--color-ink-subtle); font-size: var(--font-size-13); text-decoration: none; } a:hover { color: var(--color-ink); }
    .wait i { display: block; width: 55%; height: 13px; margin-top: 12px; border-radius: var(--radius-6); background: var(--color-line); } .wait i + i { width: 35%; }
    .more { justify-self: start; color: var(--color-ink-muted); font-weight: var(--weight-medium); } .more:hover { color: var(--color-ink); }
    .number { display: flex; align-items: center; gap: 20px; } .number b { display: block; font-size: var(--font-size-16); font-weight: var(--weight-medium); } .number span { color: var(--color-ink-subtle); }
    .none b { display: block; font-size: var(--font-size-18); font-weight: var(--weight-medium); } .none span { color: var(--color-ink-subtle); }
    .name { grid-column: 1 / -1; display: flex; flex-wrap: wrap; align-items: center; gap: 12px; } .name p { width: 100%; margin: 0; color: var(--color-ink-muted); } .name input { width: 320px; height: 44px; font-size: var(--font-size-16); } .name .pill { height: 40px; }
    @container style(--motion: full) { .say.is-busy::before { animation: blink 1s ease-in-out infinite alternate; } .wait { animation: blink 1.1s ease-in-out infinite alternate; } }
    @keyframes blink { from { opacity: .3; } }
    @media (max-width: 1100px) { .results { grid-template-columns: 1fr; } }
  `];

  private forget() { this.epoch++; clearTimeout(this.timer); this.request?.abort(); this.request = null; Object.assign(this, { query: '', items: [], next: null, busy: false, error: '', ratingsFirst: false, naming: false, starring: 0 }); }
  /** Opens for these pictures; what is new on Civitai (or the place last looked in) shows at once. */
  start(sets: { name: string; ids: string[] }[]) {
    this.forget(); this.sets = sets; this.set = 0; this.open = true;
    this.unwatch ??= visitDomain.subscribe(() => this.requestUpdate());
    void this.search('');
  }
  /** The content ratings chosen in Settings changed: what may be shown is asked for again. */
  ratingsChanged() { if (this.open) void this.search(this.query); }
  private shut() { this.forget(); this.open = false; this.unwatch?.(); this.unwatch = null; this.host.close(); }
  disconnectedCallback() { super.disconnectedCallback(); if (this.open) this.shut(); }

  private async search(query: string, more = false) {
    const token = ++this.epoch;
    clearTimeout(this.timer); this.request?.abort(); this.request = new AbortController();
    this.query = query; this.busy = true; this.error = ''; this.ratingsFirst = false;
    if (!more) { this.items = []; this.next = null; }
    try {
      const page = await findModels({ source: this.source, q: query.trim(), ...(more && this.next ? { cursor: this.next } : {}) }, this.request.signal);
      if (token !== this.epoch) return;
      this.username = String(page.username || '');
      this.items = [...new Map([...(more ? this.items : []), ...page.items || []].map(item => [item.id, item])).values()];
      this.next = page.nextCursor || null;
    } catch (error) { if (token === this.epoch && !isAbort(error)) { this.error = (error as Error).message; this.ratingsFirst = (error as { statusCode?: number }).statusCode === 428; } } finally { if (token === this.epoch) this.busy = false; }
  }
  /** The search follows the writing after a short pause; Enter looks at once. */
  private write(event: Event) {
    const words = (event.target as HTMLInputElement).value;
    this.epoch++; this.request?.abort(); this.query = words; this.items = []; this.next = null; this.busy = true; this.error = '';
    clearTimeout(this.timer); this.timer = setTimeout(() => { void this.search(words); }, PAUSE);
  }
  private place(source: Source) { this.source = source; this.naming = false; void this.search(this.query); }
  private images() { const ids = new Set(this.sets[this.set]?.ids); return (this.host?.images() || []).filter(image => ids.has(image.galleryId)); }
  private has(id: number) { const images = this.images(); return images.length > 0 && images.every(image => carried(image).some(row => Number(row.versionId) === id)); }
  private async press(version: Version, known = true) {
    const id = Number(version.id), ids = this.sets[this.set].ids;
    if (this.has(id)) { this.host.takeOut(id, ids); this.requestUpdate(); return; }
    if ('thumbnailUrl' in version) keepCover(id, version.thumbnailUrl);
    if (!this.host.put(version, ids)) return;
    this.requestUpdate();
    // The app remembers what was chosen lately; a model known by its number alone has nothing to remember.
    if (known) try { await setResourceSelected(id); } catch (error) { if (this.open) this.error = tr('chosenNotKept') + (error as Error).message; }
  }
  private async star(item: ModelVersion) {
    if (this.starring) return;
    this.starring = item.id; this.error = '';
    try {
      const result = await setResourceFavorite(item.id, !item.favorite) as { favorite?: boolean };
      item.favorite = !!result.favorite;
      if (this.source === 'favorites' && !item.favorite) await this.search(this.query); else this.items = [...this.items];
    } catch (error) { this.error = (error as Error).message; } finally { this.starring = 0; }
  }
  private async keepName(event: Event) {
    event.preventDefault();
    try { const kept = await saveProfile(String(new FormData(event.target as HTMLFormElement).get('username') || '').trim()); this.username = kept.username || ''; this.naming = false; await this.search(''); }
    catch (error) { this.error = (error as Error).message; }
  }

  private model(versions: ModelVersion[]) {
    // The star is kept for a version: one of the model's stands for it, a starred one first.
    const one = versions.find(version => version.favorite) || versions[0], name = one.modelName || one.name, picture = versions.map(version => version.thumbnailUrl).find(safePreview);
    return html`<article><span class="cover">${picture ? html`<img src=${picture} alt="" loading="lazy">` : nothing}</span><div>
      <h3>${name}<button type="button" class="star" aria-pressed=${String(!!one.favorite)} ?disabled=${this.starring === one.id} aria-label="${tr(one.favorite ? 'takeStarOff' : 'starIt')} ${name}" title=${tr(one.favorite ? 'takeStarOff' : 'starIt')} @click=${() => this.star(one)}>${one.favorite ? '★' : '☆'}</button></h3>
      <p>${[kindOf(one.type), one.baseModel, one.creator].filter(Boolean).join(' · ')}</p>
      <div class="versions">${versions.map(version => { const on = this.has(version.id); return html`<button type="button" class="pill" aria-pressed=${String(on)} title=${version.name} @click=${() => this.press(version)}>${on ? '✓' : '+'} ${version.name}</button>`; })}
        <a href=${modelUrl(one.modelId, one.id, visitDomain.get())} target="_blank" rel="noopener noreferrer">${tr('seeOnCivitai')} ↗</a></div></div></article>`;
  }

  render() {
    const images = this.images(), local = this.source === 'recent' || this.source === 'favorites', groups = new Map<number, ModelVersion[]>(), words = this.query.trim();
    for (const item of this.items) groups.set(item.modelId, [...groups.get(item.modelId) || [], item]);
    const inside = modelsOf(images), number = /^\d{1,15}$/.test(words) ? Number(words) : 0, nameless = this.source === 'mine' && (this.naming || !this.busy && !this.error && !this.username);
    const say = this.busy ? tr('lookingThere') : this.source === 'recent' ? tr('chosenBefore') : this.source === 'favorites' ? tr('starredHere') : this.source === 'mine' ? tr('publicOf', { name: this.username }) : words ? tr('foundThere') : tr('newThere');
    return html`<awiw-dialog size="wide" ?open=${this.open} finish heading=${tr('findOnCivitai')} close-label=${tr('doneFinding')} @awiw-close=${() => this.shut()}>${this.open ? html`
      <div class="to">${this.sets.length > 1 ? html`<span>${tr('putInto')}</span>${this.sets.map((set, i) => html`<button type="button" aria-pressed=${String(i === this.set)} @click=${() => { this.set = i; }}>${set.name}</button>`)}`
        : html`${this.sets[0]?.ids.length === 1 ? html`<img src=${thumbUrl(this.sets[0].ids[0])} alt="">` : nothing}<span>${this.sets[0]?.name}</span>`}</div>
      <input type="search" autofocus maxlength="512" aria-label=${tr('findOnCivitai')} placeholder=${tr('findHint')} .value=${live(this.query)} @input=${this.write} @keydown=${(event: KeyboardEvent) => { if (event.key === 'Enter' && !event.isComposing) void this.search(this.query); }}>
      <nav aria-label=${tr('whereToLook')}>${SOURCES.map(([source, label]) => html`<button type="button" aria-pressed=${String(this.source === source)} @click=${() => this.place(source)}>${tr(label)}</button>`)}</nav>
      ${inside.length ? html`<div class="in"><span>${tr('inside')}</span>${inside.map(({ row, n }) => html`<button type="button" aria-label="${tr('takeOff')} ${modelName(row)}" @click=${() => { this.host.takeOut(Number(row.versionId), images.map(image => image.galleryId)); this.requestUpdate(); }}>${cover(row)}${modelName(row)}${images.length > 1 ? html`<small>${tr('inSome', { n })}</small>` : nothing} ×</button>`)}</div>` : nothing}
      <div class="results" aria-busy=${String(this.busy)}>
        ${this.error ? html`<p class="bad" role="alert">${this.error}</p>${this.ratingsFirst ? html`<button type="button" class="more" @click=${() => openRatings()}>${tr('chooseRatings')}</button>` : nothing}` : nothing}
        ${number && !this.busy && !this.items.some(item => item.id === number) ? html`<div class="number"><div><b>${tr('versionNumbered', { n: number })}</b><span>${tr('byNumberNote')}</span></div><button type="button" class="pill" aria-pressed=${String(this.has(number))} @click=${() => this.press({ id: number, name: '' }, false)}>${tr(this.has(number) ? 'takeOff' : 'putIn')}</button></div>` : nothing}
        ${nameless ? html`<form class="name" @submit=${this.keepName}><p>${tr('nameNote')}</p><input name="username" autocomplete="off" maxlength="100" .value=${this.username} aria-label=${tr('yourUserName')} placeholder=${tr('yourUserName')}><button class="pill">${tr('keepName')}</button></form>`
          : html`${this.busy || groups.size ? html`<p class="say ${this.busy ? 'is-busy' : ''}" role="status">${say}${this.source === 'mine' && !this.busy ? html`<button type="button" @click=${() => { this.naming = true; }}>${tr('otherName')}</button>` : nothing}</p>` : nothing}
          ${[...groups.values()].map(versions => this.model(versions))}
          ${this.busy && !groups.size ? Array.from({ length: 6 }, () => html`<article class="wait"><span class="cover"></span><div><i></i><i></i></div></article>`) : nothing}
          ${this.next && !this.busy ? html`<button type="button" class="more" @click=${() => this.search(this.query, true)}>${tr(local ? 'showMore' : 'moreThere')}</button>` : nothing}
          ${!groups.size && !this.busy && !this.error && !number ? html`<div class="none" role="status"><b>${tr(local ? 'nothingHere' : 'notFoundThere')}</b><span>${tr(local ? 'lookEverywhere' : 'tryShorter')}</span></div>` : nothing}`}
      </div>` : nothing}</awiw-dialog>`;
  }
}
customElements.define('awiw-studio-finder', StudioFinder);
declare global { interface HTMLElementTagNameMap { 'awiw-studio-finder': StudioFinder } }
