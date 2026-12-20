// The stamp window (CW7, old TV:117 resourcePicker, T:185-229): the model versions a picture was made with, found under all
// models, chosen lately, starred in AWIW, or the creator's own (whose Civitai user name is kept on this PC, T16). Choosing
// puts a stamp on the open postcard (at most 20) and tells the app it was chosen lately; the star is kept on this PC.
// It is the Civitai full-screen sheet (no frame, no close word: Done or Esc), laid out as the old one (studio-civitai-publishing.css:5-33,407-442):
// the app window (awiw-dialog wide) is 1180 px with a frame, so 7 models a row would become 5 and the list would scroll.
import { LitElement, css, html, nothing } from 'lit';
import { live } from 'lit/directives/live.js';
import { findStampResources, setResourceFavorite, setResourceSelected } from '../../../data/civitai-studio.ts';
import type { StampResource } from '../../../data/civitai-studio-types.ts';
import { saveProfile } from '../../../data/civitai-settings.ts';
import { isAbort } from '../../../data/live.ts';
import { tr } from '../text.ts';
import { safePreview } from '../view.ts';
import { studioSheet } from './sheet.ts';

type Source = 'all' | 'recent' | 'favorites' | 'mine';
/** What the window asks of the screen: the stamps already on the postcard, putting one on, closing. */
type StampsHost = { chosen(): number[]; choose(version: StampResource): boolean; close(): void };
const SOURCES: Source[] = ['all', 'recent', 'favorites', 'mine'];

export class StudioStampsWindow extends LitElement {
  static properties = { open: { type: Boolean }, source: { state: true }, query: { state: true }, items: { state: true }, next: { state: true },
    busy: { state: true }, error: { state: true }, username: { state: true }, starring: { state: true } };
  declare open: boolean;
  declare source: Source; declare query: string; declare items: StampResource[]; declare next: string | null;
  declare busy: boolean; declare error: string; declare username: string; declare starring: number[];
  host!: StampsHost;
  /** The pictures found, for the postcard's stamps (old resourcePreviews.set in searchResources). */
  found = new Map<number, string | null>();
  private epoch = 0; private request: AbortController | null = null;

  constructor() { super(); this.open = false; this.source = 'all'; this.username = ''; this.reset(); }

  static styles = [...studioSheet, css`
    .in { --sheet-width: 1500px; --sheet-margin: 112px; }
    /* A starred model's star stays lime under the pointer (old .sd-model [data-s-star][aria-pressed=true] won over the hover). */
    .w:hover:not(:disabled, .star[aria-pressed=true]) { color: var(--color-ink); }
    nav .w[aria-pressed=true] { color: var(--color-ink); font-weight: var(--weight-medium); }
    form { display: flex; align-items: center; gap: 22px; max-width: 760px; margin: 0 0 14px; }
    input { box-sizing: border-box; flex: 1; min-width: 0; height: 46px; padding: 0 16px; border: 0; border-radius: var(--radius-12); outline: 0;
      background: color-mix(in srgb, var(--color-ink) 7%, transparent); color: var(--color-ink); font: inherit; font-size: var(--font-size-studio-text); color-scheme: dark; margin: 0 0 12px; }
    input:is(:hover, :focus) { background: color-mix(in srgb, var(--color-ink) 11%, transparent); }
    nav { display: flex; flex-wrap: wrap; gap: 0 26px; margin: 0 0 12px; }
    .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(190px, 1fr)); gap: 26px 18px; margin-top: 10px; }
    article { min-width: 0; }
    .cover { display: block; aspect-ratio: 3 / 4; margin-bottom: 10px; border-radius: var(--radius-8); overflow: hidden; background: var(--color-postcard-blank); }
    .cover img { display: block; width: 100%; height: 100%; object-fit: cover; }
    strong { display: block; font-size: var(--font-size-16); font-weight: var(--weight-medium); line-height: 1.3; overflow-wrap: anywhere; }
    article > span { display: block; font-size: var(--font-size-13); color: var(--color-ink-muted); overflow-wrap: anywhere; }
    small { display: block; font-size: var(--font-size-12); color: var(--color-ink-muted); }
    article > div { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
    .star { font-size: var(--font-size-18); }
  `];

  /** A new postcard or closing: what was found is forgotten; the place to look and the user name stay (old T:185). */
  reset() { this.epoch++; this.request?.abort(); this.request = null; Object.assign(this, { query: '', items: [], next: null, busy: false, error: '', starring: [] }); }
  /** New content ratings: the pictures found are forgotten and an open window looks again (old setContentRatings, T:312). */
  ratingsChanged() { this.found.clear(); if (this.open) void this.search(this.query); else this.reset(); }
  /** Opening asks for the first page of the place last looked in (old find-resource). */
  start() { this.reset(); void this.search(''); }
  private async search(query: string, more = false) {
    const token = ++this.epoch;
    this.request?.abort(); this.request = new AbortController();
    this.query = query.trim(); this.busy = true; this.error = '';
    if (!more) { this.items = []; this.next = null; }
    try {
      const page = await findStampResources({ source: this.source, q: this.query, ...(more && this.next ? { cursor: this.next } : {}) }, this.request.signal);
      if (token !== this.epoch) return;
      this.username = String((page as { username?: string }).username || '');
      this.items = [...new Map([...(more ? this.items : []), ...(page.items || [])].map(item => [item.id, item])).values()];
      this.next = page.nextCursor || null;
      for (const item of page.items || []) this.found.set(Number(item.id), item.thumbnailUrl || null);
    } catch (error) { if (token === this.epoch && !isAbort(error)) this.error = (error as Error).message; }
    finally { if (token === this.epoch) this.busy = false; }
  }
  private shut() { this.reset(); this.host.close(); }
  protected updated() { const sheet = this.renderRoot.querySelector('dialog'); if (sheet && !sheet.open) sheet.showModal(); }
  private place(source: Source) { this.source = source; void this.search(''); }
  private async choose(item: StampResource) {
    if (!this.host.choose(item)) return;
    this.requestUpdate();
    try { await setResourceSelected(item.id); }
    catch (error) { if (this.open) this.error = tr('chosenNotKept') + (error as Error).message; }
  }
  private async star(item: StampResource) {
    const id = Number(item.id);
    if (this.starring.includes(id)) return;
    this.starring = [...this.starring, id]; this.error = '';
    try {
      const result = await setResourceFavorite(id, !item.favorite) as { favorite?: boolean };
      item.favorite = !!result.favorite;
      // Taking the star off under Starred takes the model off the list (old T:215-220).
      if (this.source === 'favorites' && !item.favorite) await this.search(this.query); else this.items = [...this.items];
    } catch (error) { this.error = (error as Error).message; }
    finally { this.starring = this.starring.filter(one => one !== id); }
  }
  private async keepName(event: Event) {
    event.preventDefault();
    const username = String(new FormData(event.target as HTMLFormElement).get('username') || '').trim();
    try { await saveProfile(username); this.username = username; await this.search(''); }
    catch (error) { this.error = (error as Error).message; }
  }

  render() {
    const chosen = this.host?.chosen() || [], labels: Record<Source, string> = { all: tr('allModels'), recent: tr('chosenLately'), favorites: tr('starred'), mine: tr('myModels') };
    const empty = this.source === 'recent' ? tr('recentEmpty') : this.source === 'favorites' ? tr('starredEmpty') : this.source === 'mine' && !this.username ? tr('mineEmpty') : tr('stampsNotFound');
    if (!this.open) return nothing;
    return html`<dialog class="sv-sheet" aria-label=${tr('stampsTitle')} @cancel=${(event: Event) => { event.preventDefault(); this.shut(); }}><div class="in">
      <h2>${tr('stampsTitle')}</h2><p>${tr('stampsIntro')} · ${chosen.length} / 20</p>
      <nav aria-label=${tr('whereToLook')}>${SOURCES.map(source => html`<button type="button" class="w" aria-pressed=${String(this.source === source)} @click=${() => this.place(source)}>${labels[source]}</button>`)}</nav>
      ${this.source === 'mine' ? html`<form @submit=${this.keepName}><input name="username" .value=${live(this.username)} placeholder=${tr('yourUserName')} aria-label=${tr('yourUserName')} maxlength="200" required><button class="w">${tr('keepName')}</button></form>
        <p>${tr('mineNote')}</p>` : nothing}
      <form @submit=${(event: Event) => { event.preventDefault(); void this.search(String(new FormData(event.target as HTMLFormElement).get('query') || '')); }}>
        <input name="query" .value=${live(this.query)} aria-label=${tr('findModel')} placeholder=${tr('findModelHint')}><button class="w">${tr('find')}</button></form>
      ${this.source === 'recent' || this.source === 'favorites' ? html`<p>${this.source === 'recent' ? tr('recentNote') : tr('starredNote')}</p>` : nothing}
      ${this.error ? html`<p class="warn" role="alert">${this.error}</p>` : nothing}
      <div class="grid" aria-busy=${String(this.busy)}>${this.items.map(item => {
        const added = chosen.includes(Number(item.id)), name = item.modelName || item.name, busy = this.starring.includes(Number(item.id));
        return html`<article><span class="cover">${safePreview(item.thumbnailUrl) ? html`<img src=${item.thumbnailUrl!} alt="" loading="lazy">` : nothing}</span>
          <strong>${name}</strong><span>${item.name}</span><small>${[item.type, item.baseModel].filter(Boolean).join(' · ')}</small>
          <div><button type="button" class="w" ?disabled=${added || chosen.length >= 20} @click=${() => this.choose(item)}>${added ? tr('added') : tr('addVersion')}</button>
            <button type="button" class="w star" ?disabled=${busy} aria-busy=${String(busy)} aria-pressed=${String(!!item.favorite)} aria-label="${item.favorite ? tr('takeStarOff') : tr('starIt')} ${name}" @click=${() => this.star(item)}>${item.favorite ? '★' : '☆'}</button></div></article>`; })}</div>
      ${!this.items.length && !this.busy && !this.error ? html`<p>${empty}</p>` : nothing}
      <footer><span role="status">${this.busy ? tr('bringingModels') : this.items.length + tr('versionsCount')}</span>
        ${this.next ? html`<button type="button" class="w" ?disabled=${this.busy} @click=${() => this.search(this.query, true)}>${tr('showMore')}</button>` : nothing}
        <button type="button" class="primary" @click=${() => this.shut()}>${tr('done')}</button></footer>
    </div></dialog>`;
  }
}
customElements.define('awiw-studio-stamps', StudioStampsWindow);
declare global { interface HTMLElementTagNameMap { 'awiw-studio-stamps': StudioStampsWindow } }
