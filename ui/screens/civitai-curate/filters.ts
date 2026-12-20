// The feed conditions window (awiw-curate-filters, old K:75-91,123,736-779,811-843): the feed's name, creators (found by
// name, removed with ×), models or versions (found by name, model:ID, version:ID, AIR or address, up to 8), base models
// (Civitai's list, up to 8), the words every picture must have and the words that hide one, the order and the time
// window; Apply filters, Save feed, Restore saved and Delete feed (asked first). Editing a condition while the feed query
// runs stops the query. The frame and close word are the app window's; the inside is laid out as the old window was
// drawn (src/studio-civitai-curate.css:263-334 over the old sheet, photo civitai-shots/old/curate-filters-window-1920.png).
import { LitElement, css, html, nothing } from 'lit';
import { live } from 'lit/directives/live.js';
import { curateCatalog, findCreators, findResource, type CurateFound } from '../../data/civitai-curate.ts';
import { base } from '../../parts/base.ts';
import { windowText } from '../../parts/civitai/styles.ts';
import { controls } from '../../parts/controls.ts';
import '../../parts/dialog/dialog.ts';
import '../../parts/question/question.ts';
import type { Question } from '../../parts/question/question.ts';
import type { Feeds } from './feeds.ts';
import { creatorChosen, PERIODS, resourceLabel, SORTS, splitTerms, type FeedResource } from './rules.ts';
import { tr } from './text.ts';

/** What the window asks of the screen: the actions that change what the room shows. */
type FiltersHost = { act(action: 'load' | 'save' | 'restore' | 'delete'): void; close(): void; toast(text: string): void };
const EDITS = new Set(['load', 'restore', 'remove-creator', 'add-creator', 'remove-resource', 'remove-base', 'add-model', 'add-version', 'find-filter']);

export class CurateFilters extends LitElement {
  static properties = { open: { type: Boolean }, tick: { type: Number }, creators: { state: true }, found: { state: true }, bases: { state: true }, stale: { state: true } };
  declare open: boolean;
  /** Changes whenever the feeds state does (the screen passes its counter so the window draws again). */
  declare tick: number;
  declare creators: { username: string; userId?: number }[];
  declare found: CurateFound[];
  declare bases: string[];
  /** The server could not read Civitai's list and gave the kept one (old K:90 "The provider catalog is unavailable"). */
  declare stale: boolean;
  feeds!: Feeds;
  host!: FiltersHost;
  private creatorQuery = ''; private resourceQuery = '';
  private stop: (() => void) | null = null;

  constructor() { super(); this.open = false; this.tick = 0; this.creators = []; this.found = []; this.bases = []; this.stale = false; }

  static styles = [base, controls, windowText, css`
    :host { display: contents; }
    fieldset { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 26px 32px; min-width: 0; margin: 0; padding: 0; border: 0; }
    /* The creators take the window's width; models and base models stand side by side like the terms and the order below
       (the old sheet was 820 px wide inside and 1080 high, this window 708 by 950: side by side it still shows everything
       at 1920×1080 as the old one did). */
    fieldset > :is(.creators, .note, .pair, .name) { grid-column: 1 / -1; }
    .note { margin: -12px 0 0; font-size: var(--font-size-13); }
    label, h3, .heading { display: block; margin: 0 0 10px; font-size: var(--font-size-13); font-weight: var(--weight-regular); color: var(--color-ink-muted); }
    .heading { display: flex; gap: 10px; }
    :is(input, select, textarea) {
      box-sizing: border-box; width: 100%; min-width: 0; height: 46px; padding: 0 16px; border: 0; border-radius: var(--radius-12); outline: 0;
      background: color-mix(in srgb, var(--color-ink) 7%, transparent); color: var(--color-ink); font: inherit; font-size: var(--font-size-search-text); color-scheme: dark;
      transition: background var(--duration-fast);
    }
    :is(input, select, textarea):is(:hover, :focus) { background: color-mix(in srgb, var(--color-ink) 11%, transparent); }
    /* One line high, as the old sheet drew it (its 46 px field rule won over the taller textarea rule). */
    textarea { padding: 12px 16px; line-height: 1.6; resize: vertical; }
    .name input { height: 60px; font-size: var(--font-size-22); font-weight: var(--weight-medium); letter-spacing: -.01em; }
    label > span { display: block; margin-bottom: 10px; }
    .chips, .suggestions { display: flex; flex-wrap: wrap; gap: 6px 24px; margin: 0 0 12px; }
    .chips > span { display: inline-flex; align-items: center; gap: 8px; max-width: 100%; font-size: var(--font-size-18); font-weight: var(--weight-medium); color: var(--color-ink); }
    .chips > span > button { min-height: 28px; color: var(--color-ink-muted); font-size: var(--font-size-20); }
    .chips > span > button:hover:not(:disabled) { color: var(--color-danger); }
    .chips > small { font-size: var(--font-size-search-text); color: color-mix(in srgb, var(--color-ink) 45%, transparent); }
    form { display: flex; align-items: center; gap: 18px; }
    .go { min-height: 36px; font-size: var(--font-size-search-text); }
    .results article { display: grid; gap: 4px; padding: 14px 0 0; font-size: var(--font-size-search-text); }
    .results article > div { display: flex; flex-wrap: wrap; gap: 2px 20px; }
    .results small { color: var(--color-ink-muted); font-size: var(--font-size-13); }
    /* Under the base model field, as the old sheet drew its notes (15 px, :249). */
    .stale { margin: 0 0 14px; font-size: var(--font-size-search-text); line-height: 1.65; }
    .pair { display: grid; grid-template-columns: 1fr 1fr; gap: 32px; }
    /* The buttons stay in sight at the window's foot while the conditions scroll under them (old :287, :316-318). */
    footer { display: block; position: sticky; bottom: 0; margin: 34px 0 0; padding: 26px 0 34px;
      background: linear-gradient(to bottom, transparent, color-mix(in srgb, var(--color-raised-1) 96%, transparent) 30%); }
    footer > p { margin: 0 0 10px; font-size: var(--font-size-13); }
    .primary-row { display: flex; flex-direction: row-reverse; justify-content: flex-start; align-items: center; gap: 28px; }
    .secondary-row { display: flex; gap: 28px; margin: 6px 0 0; }
    .secondary-row > .go { color: var(--color-ink-muted); }
    .secondary-row > .delete { color: var(--color-danger); }
    awiw-question { margin: 14px 0 0; }
    @media (max-width: 760px) { fieldset { grid-template-columns: minmax(0, 1fr); } }
  `];

  connectedCallback() { super.connectedCallback(); this.stop = curateCatalog.subscribe(catalog => { this.bases = catalog.bases; this.stale = catalog.stale; }); }
  disconnectedCallback() { super.disconnectedCallback(); this.stop?.(); this.stop = null; }

  private busyFor(action: string) { return this.feeds.busy && !(this.feeds.querying && EDITS.has(action)); }
  private button(label: string, action: string, act: () => void, { disabled = false, className = 'word go' } = {}) {
    return html`<button type="button" class=${className} ?disabled=${this.busyFor(action) || disabled} @click=${() => { if (EDITS.has(action)) this.feeds.cancelForFilterEdit(); act(); }}>${label}</button>`;
  }
  private edited() { this.feeds.markDirty(); this.requestUpdate(); }
  private field(key: 'name' | 'includeTerms' | 'excludeTerms', value: string) {
    const feeds = this.feeds; if (feeds.busy && !feeds.querying || feeds.mode !== 'feed') return;
    feeds.cancelForFilterEdit();
    if (key === 'name') feeds.feed.name = value; else feeds.feed.rules[key] = splitTerms(value);
    this.edited();
  }
  private choose(key: 'sort' | 'period', value: string) { const feeds = this.feeds; if (feeds.busy && !feeds.querying) return; feeds.cancelForFilterEdit(); feeds.feed.rules[key] = value; this.edited(); }
  private find(event: Event, kind: 'creator' | 'resource' | 'base') {
    event.preventDefault();
    const feeds = this.feeds, value = String(new FormData(event.target as HTMLFormElement).get(kind === 'creator' ? 'query' : kind === 'resource' ? 'identity' : 'base') || '');
    feeds.cancelForFilterEdit();
    if (feeds.busy) return;
    if (kind === 'base') { const base = value.trim(); if (base && !feeds.feed.rules.baseModels.includes(base)) { feeds.feed.rules.baseModels.push(base); this.edited(); } (event.target as HTMLFormElement).reset(); return; }
    if (kind === 'creator') { this.creatorQuery = value; void feeds.task(async () => { this.creators = await findCreators(value); if (!this.creators.length) this.host.toast(tr('noCreator')); }); return; }
    this.resourceQuery = value; void feeds.task(async () => { this.found = await findResource(value); });
  }
  private addResource(model: CurateFound, version?: CurateFound['versions'][number]) {
    const rules = this.feeds.feed.rules, resource: FeedResource = { kind: version ? 'version' : 'model', modelId: model.modelId, modelVersionId: version?.modelVersionId || 0, name: model.name || '', versionName: version?.versionName || '', type: model.type || '', creator: model.creator || '' };
    if (!rules.resources.some(item => item.kind === resource.kind && (version ? item.modelVersionId === resource.modelVersionId : item.modelId === resource.modelId))) rules.resources.push(resource);
    this.edited();
  }
  /** Asks before deleting the saved feed; only "Delete feed" sends it (old K:830). */
  private async askDelete() {
    const question = this.renderRoot.querySelector<Question>('awiw-question');
    if (question && await question.ask()) this.host.act('delete');
  }
  /** A new feed or a different one: the finds belong to the one before. */
  reset() { this.creators = []; this.found = []; this.creatorQuery = ''; this.resourceQuery = ''; }
  /** "Save feed" without a name: the name field takes focus (old K:829). */
  async focusName() { await this.updateComplete; this.renderRoot.querySelector<HTMLInputElement>('.name input')?.focus(); }

  render() {
    const feeds = this.feeds; if (!feeds) return nothing;
    const rules = feeds.feed.rules, saved = Boolean(feeds.feed.id), canRestore = Boolean(feeds.feed.id && (feeds.dirty || feeds.applied?.request && 'rules' in feeds.applied.request));
    return html`<awiw-dialog .open=${live(this.open)} size="large" heading=${saved ? tr('whatFeedShows') : tr('aNewFeed')} close-label=${tr('closeFilters')}
      @awiw-close=${(event: Event) => { event.stopPropagation(); this.host.close(); }}>
      <fieldset ?disabled=${feeds.busy && !feeds.querying}>
        <label class="name"><span>${tr('feedName')}</span><input .value=${live(feeds.feed.name)} @input=${(event: Event) => this.field('name', (event.target as HTMLInputElement).value)}></label>
        <p class="note small">${tr('feedRulesNote')}</p>
        <section class="creators">
          <div class="heading"><span>${tr('creators')}</span><span>${rules.creators.length}</span></div>
          <div class="chips">${rules.creators.length ? rules.creators.map((creator, index) => html`<span><span>@${creator.username}</span>${this.button('×', 'remove-creator', () => { rules.creators.splice(index, 1); this.edited(); }, { className: '' })}</span>`)
            : html`<small>${tr('anyCreator')}</small>`}</div>
          <form @submit=${(event: Event) => this.find(event, 'creator')}><input name="query" .value=${live(this.creatorQuery)} aria-label=${tr('findCreator')} placeholder=${tr('searchUsername')} required
            @input=${(event: Event) => { this.feeds.cancelForFilterEdit(); this.creatorQuery = (event.target as HTMLInputElement).value; }}><button class="word go">${tr('find')}</button></form>
          <div class="suggestions">${this.creators.map(creator => { const chosen = creatorChosen(rules, creator);
            return this.button((chosen ? '✓ ' : '+ ') + '@' + creator.username, 'add-creator', () => { if (!creatorChosen(rules, creator)) { rules.creators.push({ ...creator }); this.edited(); } }, { disabled: chosen }); })}</div>
        </section>
        <section>
          <h3>${tr('modelsUpTo')}</h3>
          <div class="chips">${rules.resources.length ? rules.resources.map((resource, index) => html`<span>${resourceLabel(resource)}${this.button('×', 'remove-resource', () => { rules.resources.splice(index, 1); this.edited(); }, { className: '' })}</span>`) : html`<small>${tr('anyModel')}</small>`}</div>
          <form @submit=${(event: Event) => this.find(event, 'resource')}><input name="identity" .value=${live(this.resourceQuery)} aria-label=${tr('findModel')} placeholder=${tr('modelHint')}
            @input=${(event: Event) => { this.resourceQuery = (event.target as HTMLInputElement).value; }}><button class="word go" ?disabled=${this.busyFor('find-filter')}>${tr('find')}</button></form>
          <div class="results">${this.found.map(model => html`<article><strong>${model.name}</strong><small>${model.creator} · ${model.type}</small>${this.button(tr('useModel'), 'add-model', () => this.addResource(model))}
            <div>${model.versions.map(version => this.button(String(version.versionName || version.modelVersionId), 'add-version', () => this.addResource(model, version)))}</div></article>`)}</div>
        </section>
        <section>
          <h3>${tr('basesUpTo')}</h3>
          <div class="chips">${rules.baseModels.length ? rules.baseModels.map((base, index) => html`<span>${base}${this.button('×', 'remove-base', () => { rules.baseModels.splice(index, 1); this.edited(); }, { className: '' })}</span>`) : html`<small>${tr('anyBase')}</small>`}</div>
          <form @submit=${(event: Event) => this.find(event, 'base')}><input name="base" list="curate-base-catalog" aria-label=${tr('addBase')} placeholder=${tr('baseHint')}>
            <datalist id="curate-base-catalog">${this.bases.map(base => html`<option value=${base}></option>`)}</datalist><button class="word go">${tr('add')}</button></form>
          ${this.stale ? html`<p class="stale">${tr('catalogStale')}</p>` : nothing}
        </section>
        <label><span>${tr('includeTerms')}</span><textarea rows="3" placeholder=${tr('termsHint')} .value=${live(rules.includeTerms.join('\n'))} @input=${(event: Event) => this.field('includeTerms', (event.target as HTMLTextAreaElement).value)}></textarea></label>
        <label><span>${tr('excludeTerms')}</span><textarea rows="3" .value=${live(rules.excludeTerms.join('\n'))} @input=${(event: Event) => this.field('excludeTerms', (event.target as HTMLTextAreaElement).value)}></textarea></label>
        <div class="pair"><label><span>${tr('order')}</span><select @change=${(event: Event) => this.choose('sort', (event.target as HTMLSelectElement).value)}>${SORTS.map(sort => html`<option ?selected=${rules.sort === sort}>${sort}</option>`)}</select></label>
          <label><span>${tr('period')}</span><select @change=${(event: Event) => this.choose('period', (event.target as HTMLSelectElement).value)}>${PERIODS.map(period => html`<option ?selected=${rules.period === period}>${period}</option>`)}</select></label></div>
      </fieldset>
      <footer>${feeds.dirty ? html`<p class="small">${tr('unsavedChanges')}</p>` : nothing}
        <div class="primary-row">${this.button(tr('applyFilters'), 'load', () => this.host.act('load'), { className: 'primary' })}${this.button(tr('saveFeed'), 'save', () => this.host.act('save'))}</div>
        ${saved ? html`<div class="secondary-row">${this.button(tr('restoreSaved'), 'restore', () => this.host.act('restore'), { disabled: !canRestore })}${this.button(tr('deleteFeed'), 'delete', () => void this.askDelete(), { className: 'word go delete' })}</div>
          <awiw-question danger text=${tr('askDelete')} yes-label=${tr('deleteFeed')} no-label=${tr('cancel')}></awiw-question>` : nothing}
      </footer>
    </awiw-dialog>`;
  }
}
customElements.define('awiw-curate-filters', CurateFilters);
declare global { interface HTMLElementTagNameMap { 'awiw-curate-filters': CurateFilters } }
