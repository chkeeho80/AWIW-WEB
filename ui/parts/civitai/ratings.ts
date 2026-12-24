// The content ratings window (awiw-civitai-ratings): the five Civitai ratings as large words that light up when shown,
// "PG + PG-13" and "All ratings", Cancel (Later while none is chosen yet) and Save. Nothing changes until Save succeeds;
// a failed read offers Retry and a failed save stays in the window with the reason. One window for the page, made on first
// use and kept in document.body, opened by every Civitai screen (old and new) and by the shell.
// The value is the shared reading contentRatings (ui/data/civitai-settings.ts); saving sets it, so every screen and
// Settings › Civitai follow at once. While no rating has been chosen the window opens by itself once in the page's life
// on a Civitai screen that asks for it (promptRatingsOnce), as the old control did (src/civitai-content-ratings.js:49).
// Rebuilt from src/civitai-content-ratings.js (2026-12-20); the inside is laid out as the old window was drawn
// (src/studio-civitai-curate.css:291-307,374-376), the frame and close word are the app window's.
import { LitElement, css, html, type PropertyValues } from 'lit';
import { live } from 'lit/directives/live.js';
import { contentRatings, saveRatings } from '../../data/civitai-settings.ts';
import { failureOf, unread, type Reading } from '../../data/live.ts';
import type { ContentRatings, RatingLevel } from '../../data/settings-types.ts';
import { base, emit } from '../base.ts';
import { controls } from '../controls.ts';
import '../dialog/dialog.ts';
import { windowText } from './styles.ts';
import { tr } from './text.ts';

const OPTIONS: { id: RatingLevel; label: string }[] = [
  { id: 'PG', label: 'PG' }, { id: 'PG13', label: 'PG-13' }, { id: 'R', label: 'R' }, { id: 'X', label: 'X' }, { id: 'XXX', label: 'XXX' }];

/** "PG · PG-13 · R" for the screens' "Showing · …" words, or "Choose ratings" while none is chosen. */
export function ratingSummary(prefs: Pick<ContentRatings, 'configured' | 'levels'> | null | undefined) {
  return prefs?.configured ? OPTIONS.filter(option => prefs.levels.includes(option.id)).map(option => option.label).join(' · ') : tr('chooseRatings');
}

let shown: CivitaiRatings | null = null, prompted = false, asking = false;
const theWindow = () => shown ??= document.body.appendChild(document.createElement('awiw-civitai-ratings'));
/** Opens the window (from a screen's "Showing · …" words or its "Choose content ratings" button). */
export function openRatings() { prompted = true; theWindow().show(); }
/** Closes it unless a save is on its way (the shell leaving the Civitai screens). */
export function closeRatings() { shown?.hide(); }
/** The window is open (a screen's keys wait meanwhile); it sends 'awiw-civitai-window' whenever that changes. */
export const ratingsOpen = () => Boolean(shown?.open);
/** Whether the screen now shown asks for the window while no rating is chosen; it opens by itself only once. */
export function promptRatingsOnce(ask: boolean) { asking = ask; if (ask) theWindow().prompt(); }

export class CivitaiRatings extends LitElement {
  static properties = { open: { state: true }, draft: { state: true }, saving: { state: true }, failure: { state: true } };
  declare open: boolean;
  declare draft: RatingLevel[];
  declare saving: boolean;
  declare failure: string;
  #reading: Reading<ContentRatings> = unread();
  #dirty = false;
  #stop: () => void = () => {};

  constructor() { super(); this.open = false; this.draft = []; this.saving = false; this.failure = ''; }

  static styles = [base, controls, windowText, css`
    :host { display: contents; }
    fieldset { min-width: 0; margin: 26px 0 0; padding: 0; border: 0; }
    legend { padding: 0; margin: 0 0 18px; font-size: var(--font-size-13); color: var(--color-ink-muted); }
    /* Each rating as wide as its own words (PG-13 as wide as its big word, its line below wraps as the old one did), the
       room left shared evenly between them: the app window is narrower than the old one (708 px inside, old 820). */
    .options { display: grid; grid-template-columns: max-content min-content max-content max-content max-content; justify-content: space-between; gap: 8px 12px; }
    label { position: relative; display: flex; flex-direction: column; align-items: flex-start; gap: 10px; cursor: pointer; }
    input { position: absolute; width: 1px; height: 1px; margin: 0; opacity: 0; }
    strong {
      font-size: var(--font-size-44); font-weight: var(--weight-bold); letter-spacing: -.03em; line-height: 1; white-space: nowrap;
      color: color-mix(in srgb, var(--color-ink) 24%, transparent); transition: color var(--duration-fast);
    }
    label:hover strong { color: color-mix(in srgb, var(--color-ink) 55%, transparent); }
    label:has(:checked) strong { color: var(--color-ink); }
    label:has(:focus-visible) strong { outline: var(--focus-outline); outline-offset: var(--focus-gap); border-radius: var(--radius-6); }
    label span { display: flex; align-items: baseline; gap: 8px; font-size: var(--font-size-13); line-height: 1.45; color: var(--color-ink-muted); }
    label span::before {
      content: ''; flex: 0 0 8px; width: 8px; height: 8px; border-radius: var(--radius-pill);
      background: color-mix(in srgb, var(--color-ink) 18%, transparent); transition: background var(--duration-base);
    }
    label:has(:checked) span::before { background: var(--color-accent); }
    fieldset:disabled label { cursor: default; }
    .presets { display: flex; gap: 28px; margin: 30px 0 26px; }
    .error { margin-top: 14px; }
    footer { margin-top: 26px; }
    footer [role=status] { margin-right: auto; font-size: var(--font-size-13); color: var(--color-ink-muted); }
  `];

  connectedCallback() {
    super.connectedCallback();
    this.#reading = contentRatings.get();
    this.#stop = contentRatings.subscribe(reading => {
      this.#reading = reading;
      if (this.open && !this.#dirty && reading.data) this.draft = [...reading.data.levels];
      this.requestUpdate();
      this.prompt();
    });
  }
  disconnectedCallback() { super.disconnectedCallback(); this.#stop(); }
  protected updated(changed: PropertyValues) { if (changed.has('open')) emit(this, 'awiw-civitai-window', {}); }

  /** The first time a screen that asks finds no rating chosen, the window opens by itself. */
  prompt() { const data = this.#reading.data; if (asking && !prompted && data && !data.configured) openRatings(); }

  show() {
    this.#dirty = false; this.failure = '';
    this.draft = [...(this.#reading.data?.levels ?? [])];
    this.open = true;
  }
  hide() { if (!this.saving) this.open = false; }

  #pick(levels: RatingLevel[]) { this.#dirty = true; this.draft = levels; }
  #toggle(level: RatingLevel, on: boolean) { this.#pick(OPTIONS.filter(option => option.id === level ? on : this.draft.includes(option.id)).map(option => option.id)); }

  async #save(event: Event) {
    event.preventDefault();
    if (this.saving || !this.#reading.data || !this.draft.length) return;
    this.saving = true; this.failure = '';
    try { await saveRatings([...this.draft]); this.saving = false; this.hide(); }
    catch (error) { this.failure = failureOf(error).message || tr('ratingsLoadFailed'); }
    this.saving = false;
  }

  render() {
    const { data, error } = this.#reading, loading = !data && !error, locked = this.saving || loading;
    const status = this.saving ? tr('saving') : loading ? tr('ratingsLoading') : this.draft.length ? '' : tr('ratingsPickOne');
    const failure = this.failure || (error ? error.message || tr('ratingsLoadFailed') : '');
    return html`<awiw-dialog .open=${live(this.open)} size="large" heading=${tr('ratingsTitle')} close-label=${tr('close')} ?busy=${this.saving}
      @awiw-close=${(event: Event) => { event.stopPropagation(); if (this.saving) this.requestUpdate(); else this.open = false; }}>
      <form @submit=${this.#save}>
        <p>${tr('ratingsIntro')}</p>
        <fieldset ?disabled=${locked}><legend>${tr('ratingsLegend')}</legend>
          <div class="options">${OPTIONS.map(option => html`<label><input type="checkbox" name="rating" value=${option.id} .checked=${live(this.draft.includes(option.id))}
            @change=${(event: Event) => this.#toggle(option.id, (event.target as HTMLInputElement).checked)}><strong>${option.label}</strong><span>${tr('rating-' + option.id)}</span></label>`)}</div>
          <div class="presets"><button type="button" class="word go" @click=${() => this.#pick(['PG', 'PG13'])}>PG + PG-13</button>
            <button type="button" class="word go" @click=${() => this.#pick(OPTIONS.map(option => option.id))}>${tr('ratingsAll')}</button></div>
        </fieldset>
        <p class="small">${tr('ratingsNote')}</p>
        ${failure ? html`<p class="warn error" role="alert">${failure}</p>` : ''}
        ${error && !data ? html`<button type="button" class="word go" @click=${() => contentRatings.refresh()}>${tr('retry')}</button>` : ''}
        <footer><span role="status">${status}</span>
          <button type="button" class="word go" ?disabled=${this.saving} @click=${() => this.hide()}>${tr(data?.configured ? 'cancel' : 'later')}</button>
          <button type="submit" class="primary" ?disabled=${locked || !data || !this.draft.length}>${tr('ratingsSave')}</button></footer>
      </form>
    </awiw-dialog>`;
  }
}
customElements.define('awiw-civitai-ratings', CivitaiRatings);
declare global { interface HTMLElementTagNameMap { 'awiw-civitai-ratings': CivitaiRatings } }
