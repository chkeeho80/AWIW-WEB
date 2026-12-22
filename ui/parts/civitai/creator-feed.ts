// The window that adds a Civitai creator to a saved Curate feed (awiw-civitai-creator-feed): the saved feeds (★ first), a
// feed that already has the creator greyed with ✓, or "+ New feed for this creator" (name, Create & add: only this creator,
// newest first, all time). Opened from Search's model page and Curate's "About this picture"; one window for the page,
// made on first use and kept in document.body. The list is read fresh each time it opens (ui/data/civitai-curate.ts).
// Rebuilt from src/civitai-creator-actions.js createCreatorFeedPicker (2026-12-20); the inside is laid out as the old
// window was drawn (src/studio-civitai-curate.css:351-362), the frame and close word are the app window's.
import { LitElement, css, html, type PropertyValues } from 'lit';
import { live } from 'lit/directives/live.js';
import { addFeedCreator, feedList, saveFeed } from '../../data/civitai-curate.ts';
import type { CurateFeed } from '../../data/civitai-types.ts';
import { failureOf, isAbort } from '../../data/live.ts';
import { base, emit } from '../base.ts';
import { controls } from '../controls.ts';
import '../dialog/dialog.ts';
import { windowText } from './styles.ts';
import { tr } from './text.ts';

type Saved = (feed: CurateFeed, added: boolean) => void;
type Options = { toast(text: string): void; onSaved?: Saved };
const fold = (value: string) => String(value || '').normalize('NFKC').toLowerCase().replaceAll('ß', 'ss').replaceAll('ς', 'σ');
/** A Civitai user name as the server takes it (old usernameOf), or '' when it is not one. */
function usernameOf(value: unknown) {
  const name = typeof value === 'string' ? value.normalize('NFKC').trim().replace(/^@/, '') : '';
  return name && name.length <= 96 && !/\s|[\u0000-\u001f\u007f-\u009f\p{Cf}]/u.test(name) && !['.', '..'].includes(name) ? name : '';
}

let shown: CivitaiCreatorFeed | null = null;
/** Opens the window for `username` (an invalid name opens nothing). A window already open for another creator is replaced. */
export function openCreatorFeed(username: unknown, options: Options) {
  const name = usernameOf(username);
  if (!name) return;
  (shown ??= document.body.appendChild(document.createElement('awiw-civitai-creator-feed'))).show(name, options);
}
export function closeCreatorFeed() { shown?.hide(); }
/** The window is open; it sends 'awiw-civitai-window' whenever that changes. */
export const creatorFeedOpen = () => Boolean(shown?.open);

export class CivitaiCreatorFeed extends LitElement {
  static properties = { open: { state: true }, username: { state: true }, feeds: { state: true }, fresh: { state: true }, busy: { state: true },
    failure: { state: true }, creating: { state: true }, name: { state: true } };
  declare open: boolean;
  declare username: string;
  declare feeds: CurateFeed[];
  /** The list was read since the window opened (until then: "Loading saved feeds…"). */
  declare fresh: boolean;
  declare busy: boolean;
  declare failure: { message: string; loadFailed: boolean } | null;
  declare creating: boolean;
  declare name: string;
  #options: Options = { toast: () => {} };
  #stop: (() => void) | null = null;
  #request: AbortController | null = null;

  constructor() { super(); this.open = false; this.username = ''; this.feeds = []; this.fresh = false; this.busy = false; this.failure = null; this.creating = false; this.name = ''; }

  static styles = [base, controls, windowText, css`
    :host { display: contents; }
    .who { margin: -24px 0 0; }
    .intro { margin: 34px 0 14px; }
    .list { display: grid; margin: 14px 0 0; }
    .row {
      display: flex; align-items: baseline; justify-content: space-between; gap: 20px; width: 100%; padding: 12px 0; text-align: left;
      transition: color var(--duration-fast), padding var(--duration-base) var(--ease-out);
    }
    .row strong { font-size: var(--font-size-28); font-weight: var(--weight-bold); letter-spacing: -.01em; overflow-wrap: anywhere; }
    .row small { margin-left: 14px; font-size: var(--font-size-13); color: var(--color-ink-muted); }
    .row > span:last-child { font-size: var(--font-size-22); color: var(--color-ink-muted); }
    .row:not(:disabled):hover, .row:not(:disabled):hover > span:last-child { padding-left: 12px; color: var(--color-accent); }
    .row:not(:disabled):hover > span:last-child { padding-left: 0; }
    .row:disabled { opacity: .45; }
    .star { color: var(--color-progress); }
    [role=status], .warn { margin: 14px 0 0; }
    .new { display: block; padding-top: 26px; }
    form { display: flex; align-items: flex-end; gap: 24px; }
    form label { display: flex; flex: 1 1 0; flex-direction: column; gap: 10px; min-width: 0; font-size: var(--font-size-13); color: var(--color-ink-muted); }
    input {
      width: 100%; height: 46px; padding: 0 16px; border: 0; border-radius: var(--radius-12); outline: 0;
      background: color-mix(in srgb, var(--color-ink) 7%, transparent); color: var(--color-ink); font: inherit; font-size: var(--font-size-14);
      transition: background var(--duration-fast);
    }
    input:is(:hover, :focus) { background: color-mix(in srgb, var(--color-ink) 11%, transparent); }
    .new p { margin: 14px 0 0; }
  `];

  show(username: string, options: Options) {
    this.#close();
    this.#options = options; this.username = username; this.name = '@' + username;
    this.feeds = []; this.fresh = false; this.busy = false; this.failure = null; this.creating = false;
    this.#stop = feedList.subscribe(({ data, error }) => {
      this.fresh = true;
      this.feeds = error ? [] : data?.items ?? [];
      this.failure = error ? { message: error.message, loadFailed: true } : null;
    });
    feedList.refresh();
    this.open = true;
  }
  /** Closing waits while a save is on its way (reading the list does not hold it). */
  hide() { if (!this.busy) this.#close(); }
  #close() { this.#request?.abort(); this.#request = null; this.#stop?.(); this.#stop = null; this.busy = false; this.open = false; }

  protected updated(changed: PropertyValues) { if (changed.has('open')) emit(this, 'awiw-civitai-window', {}); }

  #retry() { this.fresh = false; this.failure = null; feedList.refresh(); }

  async #save(id: string | null, name = '') {
    if (this.busy) return;
    const request = this.#request = new AbortController(), username = this.username, { toast, onSaved } = this.#options;
    this.busy = true; this.failure = null;
    try {
      const result = id ? await addFeedCreator(id, username, request.signal)
        : { feed: await saveFeed({ name, rules: { creators: [{ username }], sort: 'Newest', period: 'AllTime' } }, request.signal), added: true };
      if (request !== this.#request) return;
      this.#close();
      onSaved?.(result.feed, result.added);
      toast(result.added ? tr('feedSaved', { name: result.feed.name }) : tr('feedAlreadyIn'));
    } catch (error) {
      if (request !== this.#request || isAbort(error)) return;
      this.failure = { message: failureOf(error).message || tr('feedSaveFailed'), loadFailed: false };
      this.busy = false;
    }
  }

  async #startNew() {
    this.creating = true;
    await this.updateComplete;
    this.renderRoot.querySelector<HTMLInputElement>('input')?.focus();
  }

  #row(feed: CurateFeed) {
    const creators = feed.rules?.creators ?? [], included = creators.some(item => fold(item.username) === fold(this.username));
    return html`<button type="button" class="row" ?disabled=${this.busy || included} @click=${() => void this.#save(feed.id)}>
      <span>${feed.favorite ? html`<span class="star" aria-label=${tr('favorite')}>★</span> ` : ''}<strong>${feed.name}</strong><small>${included ? tr('feedAlready') : tr('feedCreators', { count: creators.length })}</small></span>
      <span aria-hidden="true">${included ? '✓' : '+'}</span></button>`;
  }

  render() {
    const saving = this.busy && this.fresh, sorted = [...this.feeds].sort((a, b) => Number(Boolean(b.favorite)) - Number(Boolean(a.favorite)));
    return html`<awiw-dialog .open=${live(this.open)} size="large" heading=${tr('feedTitle')} close-label=${tr('close')} ?busy=${saving}
      @awiw-close=${(event: Event) => { event.stopPropagation(); if (saving) this.requestUpdate(); else this.#close(); }}>
      <p class="who">@${this.username}</p>
      <p class="intro">${tr('feedIntro')}</p>
      ${this.failure ? html`<p class="warn" role="alert">${this.failure.message}</p>${this.failure.loadFailed ? html`<button type="button" class="word go" @click=${() => this.#retry()}>${tr('retry')}</button>` : ''}` : ''}
      ${!this.fresh ? html`<p role="status">${tr('feedLoading')}</p>`
        : html`<div class="list">${sorted.length ? sorted.map(feed => this.#row(feed)) : html`<p>${tr('feedNone')}</p>`}</div>`}
      ${saving ? html`<p role="status">${tr('saving')}</p>` : ''}
      <div class="new">${this.creating ? html`<form @submit=${(event: Event) => { event.preventDefault(); const name = this.name.trim(); if (name) void this.#save(null, name); }}>
          <label><span>${tr('feedNewName')}</span><input name="name" maxlength="160" required .value=${live(this.name)} ?disabled=${this.busy}
            @input=${(event: Event) => { this.name = (event.target as HTMLInputElement).value; }}></label>
          <button class="primary" ?disabled=${this.busy || !this.fresh}>${tr('feedCreate')}</button></form>
        <p class="small">${tr('feedNewNote')}</p>`
        : html`<button type="button" class="word go" ?disabled=${this.busy || !this.fresh || this.feeds.length >= 100} @click=${() => void this.#startNew()}>${tr('feedNew')}</button>`}</div>
    </awiw-dialog>`;
  }
}
customElements.define('awiw-civitai-creator-feed', CivitaiCreatorFeed);
declare global { interface HTMLElementTagNameMap { 'awiw-civitai-creator-feed': CivitaiCreatorFeed } }
