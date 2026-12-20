// The window that registers a Civitai image collection (awiw-curate-collection, old K:129-132,612-651,806-810): its address
// or number and Register collection, or a search by name (Most Followers: the first page only; Newest: more pages) with
// Register on each found one. Registering walks into the collection. Closing while Civitai is asked forgets the answer.
// A missing key offers Civitai key settings. The frame and close word are the app window's; the inside is laid out as the
// old window was drawn (src/studio-civitai-curate.css:263-307,322-332, photo civitai-shots/old/curate-collection-window-1920.png).
import { LitElement, css, html, nothing } from 'lit';
import { live } from 'lit/directives/live.js';
import { registerCollection, searchCollections } from '../../data/civitai-curate.ts';
import type { CurateCollection } from '../../data/civitai-types.ts';
import { isAbort } from '../../data/live.ts';
import { base } from '../../parts/base.ts';
import { windowText } from '../../parts/civitai/styles.ts';
import { controls } from '../../parts/controls.ts';
import '../../parts/dialog/dialog.ts';
import { needsKey } from './rules.ts';
import { tr } from './text.ts';
import { thumbnailUrl } from './view.ts';

/** What the window asks of the screen. */
type CollectionHost = { registered(item: CurateCollection): void; keySettings(): void; close(): void; collections(): CurateCollection[] };
const previewNotice = (status: unknown) => status === 'filtered' ? tr('hiddenByRatings') : status === 'unrated' ? tr('unratedPreview') : '';

export class CurateCollectionWindow extends LitElement {
  static properties = { open: { type: Boolean }, busy: { state: true }, error: { state: true }, auth: { state: true }, identity: { state: true }, query: { state: true },
    sort: { state: true }, results: { state: true }, cursor: { state: true }, searched: { state: true }, applied: { state: true } };
  declare open: boolean;
  declare busy: boolean; declare error: string; declare auth: boolean;
  declare identity: string; declare query: string; declare sort: string;
  declare results: CurateCollection[]; declare cursor: string | number | null; declare searched: boolean;
  declare applied: { query: string; sort: string } | null;
  host!: CollectionHost;
  private epoch = 0; private request: AbortController | null = null;

  constructor() { super(); this.open = false; this.forget(); }

  static styles = [base, controls, windowText, css`
    :host { display: contents; }
    p { margin: 0 0 14px; font-size: var(--font-size-search-text); line-height: 1.65; }
    .register { display: flex; align-items: flex-end; gap: 24px; margin: 10px 0 0; }
    .register label { flex: 1 1 0; }
    label > span { display: block; margin: 0 0 10px; font-size: var(--font-size-13); color: var(--color-ink-muted); }
    :is(input, select) {
      box-sizing: border-box; width: 100%; min-width: 0; height: 46px; padding: 0 16px; border: 0; border-radius: var(--radius-12); outline: 0;
      background: color-mix(in srgb, var(--color-ink) 7%, transparent); color: var(--color-ink); font: inherit; font-size: var(--font-size-search-text); color-scheme: dark;
      transition: background var(--duration-fast);
    }
    :is(input, select):is(:hover, :focus) { background: color-mix(in srgb, var(--color-ink) 11%, transparent); }
    [role=status], [role=alert] { margin: 14px 0 0; }
    details { margin: 40px 0 0; }
    summary { margin: 0 0 14px; cursor: pointer; color: var(--color-ink); font-size: var(--font-size-20); font-weight: var(--weight-medium); }
    .search { display: grid; grid-template-columns: minmax(0, 1fr) 180px auto; align-items: center; gap: 18px; margin: 0 0 12px; }
    .go { min-height: 36px; font-size: var(--font-size-search-text); }
    .results { display: grid; gap: 18px; margin: 18px 0; }
    .results > article { display: flex; align-items: center; gap: 16px; }
    .results img { width: 54px; height: 70px; border-radius: var(--radius-search-picture); object-fit: cover; }
    .results article > div { display: flex; flex: 1 1 0; min-width: 0; flex-direction: column; gap: 2px; }
    .results strong { font-size: var(--font-size-18); font-weight: var(--weight-medium); }
    .results small { font-size: var(--font-size-13); color: var(--color-ink-muted); }
  `];

  /** New ratings, or the window closed: what was found and asked is forgotten (old K:709-710). */
  forget() {
    this.epoch++; this.request?.abort(); this.request = null;
    Object.assign(this, { busy: false, error: '', auth: false, identity: '', query: '', sort: 'Most Followers', results: [], cursor: null, searched: false, applied: null });
  }
  private close() { this.epoch++; this.request?.abort(); this.busy = false; this.host.close(); }
  private async task(work: (token: number, signal: AbortSignal) => Promise<void>) {
    if (this.busy) return;
    const token = ++this.epoch; this.request = new AbortController(); this.busy = true; this.error = ''; this.auth = false;
    try { await work(token, this.request.signal); }
    catch (error) { if (token === this.epoch && !isAbort(error)) { this.error = (error as Error).message; this.auth = needsKey(error); } }
    finally { if (token === this.epoch) this.busy = false; }
  }
  private register(identity: string) {
    void this.task(async (token, signal) => {
      const item = await registerCollection(identity, signal);
      if (item.type !== 'Image') throw new Error(tr('imagesOnly'));
      if (token !== this.epoch) return;
      this.busy = false; this.epoch++; this.host.registered(item);
    });
  }
  private search(more = false) {
    if (more && !this.cursor) return;
    this.searched = true;
    const applied = { query: this.query, sort: this.sort };
    void this.task(async (token, signal) => {
      const data = await searchCollections({ ...applied, ...(more ? { cursor: this.cursor } : {}) }, signal);
      if (token !== this.epoch) return;
      const items = (data.items || []).filter(item => item.type === 'Image');
      this.results = [...new Map((more ? [...this.results, ...items] : items).map(item => [item.id, item])).values()];
      this.cursor = applied.sort === 'Newest' ? data.nextCursor ?? null : null; this.applied = applied;
    });
  }
  private edit(key: 'query' | 'sort', value: string) { if (this.busy) return; this[key] = value; this.cursor = null; }

  render() {
    const changed = this.applied && (this.applied.query !== this.query || this.applied.sort !== this.sort), saved = this.host?.collections() || [];
    return html`<awiw-dialog .open=${live(this.open)} size="large" heading=${tr('collectionTitle')} close-label=${tr('close')} ?busy=${this.busy}
      @awiw-close=${(event: Event) => { event.stopPropagation(); this.close(); }}>
      <p class="small">${tr('collectionIntro')}</p>
      <form class="register" @submit=${(event: Event) => { event.preventDefault(); if (!this.busy) this.register(this.identity); }}>
        <label><span>${tr('collectionField')}</span><input name="identity" autofocus required placeholder="https://civitai.com/collections/12345" .value=${live(this.identity)} ?disabled=${this.busy}
          @input=${(event: Event) => { if (!this.busy) this.identity = (event.target as HTMLInputElement).value; }}></label>
        <button class="primary" ?disabled=${this.busy}>${tr('registerCollection')}</button></form>
      ${this.busy ? html`<p role="status" class="small">${tr('checkingCivitai')}</p>` : nothing}
      ${this.error ? html`<p class="warn" role="alert">${this.error}${this.auth ? html` <button type="button" class="word go" @click=${() => this.host.keySettings()}>${tr('keySettings')}</button>` : nothing}</p>` : nothing}
      <details ?open=${this.searched}><summary>${tr('searchCollections')}</summary>
        <form class="search" @submit=${(event: Event) => { event.preventDefault(); if (!this.busy) this.search(); }}>
          <input name="query" ?disabled=${this.busy} .value=${live(this.query)} aria-label=${tr('collectionName')} placeholder=${tr('collectionName')} @input=${(event: Event) => this.edit('query', (event.target as HTMLInputElement).value)}>
          <select name="sort" ?disabled=${this.busy} aria-label=${tr('sortCollections')} @change=${(event: Event) => this.edit('sort', (event.target as HTMLSelectElement).value)}>
            ${['Most Followers', 'Newest'].map(sort => html`<option value=${sort} ?selected=${this.sort === sort}>${sort === 'Newest' ? tr('newest') : tr('mostFollowers')}</option>`)}</select>
          <button class="word go" ?disabled=${this.busy}>${tr('search')}</button></form>
        ${this.sort === 'Most Followers' ? html`<p class="small">${tr('followersNote')}</p>` : nothing}
        ${changed ? html`<p class="small">${tr('searchChanged')}</p>` : nothing}
        <div class="results">${this.results.map(item => { const done = saved.some(own => own.id === item.id);
          return html`<article>${item.previewUrl ? html`<img src=${thumbnailUrl(item.previewUrl) || ''} alt="" loading="lazy" decoding="async">` : nothing}<div><strong>${item.name}</strong><small>${item.creator || 'Civitai'}</small>${previewNotice(item.previewStatus) ? html`<small>${previewNotice(item.previewStatus)}</small>` : nothing}</div>
            <button type="button" class="word go" ?disabled=${this.busy || done} @click=${() => this.register(String(item.id))}>${done ? tr('registered') : tr('register')}</button></article>`; })}
          ${this.searched && !this.results.length && !this.busy && !this.error ? html`<p class="small">${tr('noCollections')}</p>` : nothing}</div>
        ${this.cursor ? html`<button type="button" class="word go" ?disabled=${this.busy} @click=${() => this.search(true)}>${tr('loadMoreShort')}</button>` : nothing}
      </details>
    </awiw-dialog>`;
  }
}
customElements.define('awiw-curate-collection', CurateCollectionWindow);
declare global { interface HTMLElementTagNameMap { 'awiw-curate-collection': CurateCollectionWindow } }
