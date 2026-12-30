// Civitai › Updates (#civitai/updates): a front page. Everything posted since the last visit on one sheet (the newest post
// large), what was seen before as quiet lists by month below, and a post opens as one reading column over the page.
// Rebuilt from src/civitai-updates.js and src/civitai-updates-view.js (2026-12-20); the classes and the layout are the old
// screen's as it was drawn. What the person chose (source, words, type, topic, the open post) and the posts already read
// are kept while the page lives, as the old screen did, so coming back shows the same place.
import { LitElement, html, nothing, type PropertyValues } from 'lit';
import { keyed } from 'lit/directives/keyed.js';
import { live } from 'lit/directives/live.js';
import { contentRatings, visitDomain } from '../../data/civitai-settings.ts';
import type { UpdateDetail, UpdateItem, UpdatesCatalog } from '../../data/civitai-types.ts';
import { failureOf, isAbort } from '../../data/live.ts';
import { queryKey, readUpdate, refetchUpdate, refreshUpdates, rereadUpdates, updatesOf, type UpdatesValue } from '../../data/civitai-updates.ts';
import { base } from '../../parts/base.ts';
import { openRatings, ratingSummary } from '../../parts/civitai/ratings.ts';
import { readerView, type Heading } from './reader.ts';
import { updatesStyles } from './styles.ts';
import { dateTime, monthLabel, shortDate, sourceLabel, tr } from './text.ts';
import { excerptOf, identity, isFresh, meaningfulLabel, monthGroups, nextBoundary, sourceCount, SOURCES, visitMark, withoutMedia } from './view.ts';

const VISIT_KEY = 'awiw.civitai.updates.visit';
const EMPTY: UpdatesCatalog = { items: [], sources: [], counts: {}, facets: { tags: [], types: [] } };
/** What the screen keeps while the page lives (the old screen was made once per page). */
const memory = {
  source: 'all', query: '', type: '', tag: '', topicsOpen: false,
  selected: '', detail: null as UpdateDetail | null, catalog: EMPTY, loading: true,
  /** The visit mark, worked out on the first visit of the page's life. */
  since: null as number | null,
  ratingKey: '', cache: new Map<string, UpdateDetail>(),
};

export class CivitaiUpdates extends LitElement {
  static styles = [base, updatesStyles];
  private error = '';
  private detailError = '';
  private refreshing = false;
  private reading = false;
  private ratings: { configured: boolean; levels: string[] } | null = null;
  private domain = visitDomain.get();
  private headings: Heading[] = [];
  private activeSection = 0;
  private stops: (() => void)[] = [];
  private stopList: (() => void) | null = null;
  private listWaiters: (() => void)[] = [];
  /** Answers that arrive after leaving, or after the ratings changed, are dropped. */
  private generation = 0;
  private detailSequence = 0;
  private detailRequest: AbortController | null = null;
  private searchTimer: ReturnType<typeof setTimeout> | undefined;
  private freshTimer: ReturnType<typeof setTimeout> | undefined;
  private autoRefresh = false;
  private resetList = false;
  private resetReader = false;
  private rereadAfterList = '';
  private readonly onKey = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || event.defaultPrevented || !this.isConnected) return;
    if (event.composedPath().some(node => node instanceof HTMLDialogElement) || document.querySelector('dialog[open]')) return;
    if (memory.selected) { event.preventDefault(); this.closeDetail(); this.requestUpdate(); }
    else if (memory.topicsOpen) { event.preventDefault(); memory.topicsOpen = false; this.requestUpdate(); }
  };

  connectedCallback() {
    super.connectedCallback();
    this.generation++;
    if (memory.since === null) {
      memory.since = 0;
      try {
        const mark = visitMark(JSON.parse(localStorage.getItem(VISIT_KEY) || 'null'), Date.now());
        memory.since = mark.since; localStorage.setItem(VISIT_KEY, JSON.stringify(mark.store));
      } catch { /* Without storage every visit shows the last 7 days as new. */ }
    }
    document.addEventListener('keydown', this.onKey);
    this.stops = [
      contentRatings.subscribe(({ data }) => { if (data) this.ratingsChanged(data); }),
      visitDomain.subscribe(domain => { this.domain = domain; this.requestUpdate(); }),
    ];
    const ratings = contentRatings.get().data;
    if (ratings) this.ratings = { configured: ratings.configured === true, levels: [...ratings.levels] };
    this.autoRefresh = true;
    this.watchList();
    contentRatings.refresh();
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this.generation++; this.detailSequence++;
    this.detailRequest?.abort(); this.detailRequest = null;
    this.stopList?.(); this.stopList = null;
    for (const stop of this.stops) stop();
    this.stops = [];
    clearTimeout(this.searchTimer); clearTimeout(this.freshTimer);
    document.removeEventListener('keydown', this.onKey);
    this.refreshing = false; this.reading = false; this.headings = [];
    for (const done of this.listWaiters.splice(0)) done();
  }

  // The list: one shared value per filter. Changing the filter leaves the old one (its read stops) and watches the new.
  private watchList() {
    this.stopList?.();
    const key = queryKey({ source: memory.source, q: memory.query, type: memory.type, tag: memory.tag });
    this.stopList = updatesOf(key).subscribe(value => this.listRead(value));
  }
  private stopWatchingList() { this.stopList?.(); this.stopList = null; clearTimeout(this.freshTimer); }

  private listRead({ data, error }: UpdatesValue) {
    if (error) { this.error = error.message; memory.loading = false; }
    else if (data) {
      memory.catalog = data; memory.loading = false; this.error = '';
      const selected = data.items.find(item => identity(item) === memory.selected);
      if (memory.selected && !selected) this.closeDetail();
      const item = memory.detail?.item;
      const changed = selected && item && (item.updatedAt !== selected.updatedAt || item.bodyFetchedAt !== selected.bodyFetchedAt);
      this.scheduleFresh();
      if (this.rereadAfterList && this.rereadAfterList === memory.selected) this.read(memory.selected, false, true);
      else if (changed && !this.reading) this.read(memory.selected, false, true);
      this.rereadAfterList = '';
      if (this.autoRefresh && data.sources.some(source => source.stale) && !this.refreshing) void this.refresh('all', false);
      this.autoRefresh = false;
    }
    this.requestUpdate();
    for (const done of this.listWaiters.splice(0)) done();
  }
  private nextList() { return new Promise<void>(resolve => { if (this.stopList) this.listWaiters.push(resolve); else resolve(); }); }

  /** The "new" marks go out on their own: one timer to the next moment one changes. */
  private scheduleFresh() {
    clearTimeout(this.freshTimer);
    const wait = nextBoundary(memory.catalog.items, Date.now());
    if (wait !== null) this.freshTimer = setTimeout(() => { this.requestUpdate(); this.scheduleFresh(); }, wait);
  }

  private applyFilters() { clearTimeout(this.searchTimer); this.resetList = true; this.watchList(); }

  private async refresh(source = 'all', force = true) {
    if (this.refreshing) return;
    const current = this.generation;
    this.refreshing = true; this.error = ''; this.requestUpdate();
    try {
      // Not cancelled on leaving: the server may already be fetching; only its answer is dropped.
      await refreshUpdates(source, force);
      if (current !== this.generation) return;
      const next = this.nextList(); updatesOf(this.listKey()).nudge(); await next;
    } catch (error) { if (current === this.generation && !isAbort(error)) this.error = failureOf(error).message; }
    finally { if (current === this.generation) { this.refreshing = false; this.requestUpdate(); } }
  }
  private listKey() { return queryKey({ source: memory.source, q: memory.query, type: memory.type, tag: memory.tag }); }

  private closeDetail() {
    this.detailSequence++; this.detailRequest?.abort();
    memory.selected = ''; memory.detail = null; this.reading = false; this.detailError = '';
  }

  private async read(selected: string, force = false, revalidate = false) {
    this.detailRequest?.abort();
    const current = this.generation, sequence = ++this.detailSequence, changed = memory.selected !== selected;
    const cached = memory.cache.get(selected), summary = memory.catalog.items.find(item => identity(item) === selected);
    if (changed) memory.detail = cached || null;
    memory.selected = selected; this.detailError = '';
    if (changed) this.resetReader = true;
    if (!force && !revalidate && cached && summary && cached.item.updatedAt === summary.updatedAt && cached.item.bodyFetchedAt === summary.bodyFetchedAt && !summary.bodyStale) {
      memory.detail = cached; this.reading = false; this.requestUpdate(); return;
    }
    const controller = this.detailRequest = new AbortController();
    this.reading = true; this.requestUpdate();
    const [source, id] = selected.split(':');
    try {
      const detail = await (force ? refetchUpdate : readUpdate)(source, id, controller.signal);
      if (current !== this.generation || sequence !== this.detailSequence) return;
      memory.cache.set(selected, detail); memory.detail = detail; this.reading = false;
      const latest = memory.catalog.items.find(item => identity(item) === selected);
      if (latest && latest.updatedAt === detail.item.updatedAt) {
        latest.bodyFetchedAt = detail.item.bodyFetchedAt; latest.bodyStale = detail.item.bodyUpdatedAt !== detail.item.updatedAt;
        if (!latest.bodyExcerpt && typeof detail.item.body === 'string') latest.bodyExcerpt = detail.item.body.replace(/\s+/g, ' ').trim().slice(0, 280);
      }
      this.requestUpdate();
    } catch (error) {
      if (current === this.generation && sequence === this.detailSequence && !isAbort(error)) { this.detailError = failureOf(error).message; this.reading = false; this.requestUpdate(); }
    }
  }

  private refreshDetail() {
    const selected = memory.selected;
    if (!selected.startsWith('changelog:')) { void this.read(selected, true); return; }
    // A changelog entry is fetched with its whole source, then read again.
    const current = this.generation;
    void this.refresh('changelog').then(() => { if (this.isConnected && current === this.generation && memory.selected === selected) void this.read(selected, false, true); });
  }

  /** A new rating choice hides the pictures on screen, forgets the posts read and reads the list (and the open post) again. */
  private ratingsChanged(prefs: { configured?: boolean; levels?: string[]; mask?: number; revision?: number }) {
    this.ratings = { configured: prefs.configured === true, levels: Array.isArray(prefs.levels) ? [...prefs.levels] : [] };
    const key = JSON.stringify([prefs.configured, prefs.mask, prefs.revision]), before = memory.ratingKey;
    memory.ratingKey = key;
    if (!before || key === before) { this.requestUpdate(); return; }
    this.generation++; this.detailSequence++; this.detailRequest?.abort(); clearTimeout(this.searchTimer);
    memory.cache.clear(); this.refreshing = false; this.reading = false;
    memory.catalog = { ...memory.catalog, items: memory.catalog.items.map(withoutMedia) };
    if (memory.detail) memory.detail = { ...memory.detail, item: withoutMedia(memory.detail.item) };
    this.rereadAfterList = memory.selected;
    this.watchList();
    this.requestUpdate();
  }


  protected updated(changed: PropertyValues) {
    super.updated(changed);
    const root = this.renderRoot as ShadowRoot;
    if (this.resetList) { this.resetList = false; const page = root.querySelector('.un-page'); if (page) page.scrollTop = 0; }
    if (this.resetReader) { this.resetReader = false; const scroll = root.querySelector('.un-reader-scroll'); if (scroll) scroll.scrollTop = 0; }
    const field = root.querySelector<HTMLInputElement>('.un-field');
    if (field && field.value !== memory.query && root.activeElement !== field) field.value = memory.query;
    this.syncOutline();
  }

  // The post's own contents at the side: its first 64 headings, the one being read lit.
  private syncOutline() {
    const root = this.renderRoot as ShadowRoot;
    const found = [...root.querySelectorAll<HTMLElement>('.un-prose :is(h1,h2,h3,h4)')].filter(heading => heading.textContent!.trim()).slice(0, 64);
    const next = found.map(heading => ({ level: heading.tagName.slice(1), text: heading.textContent!.trim(), element: heading }));
    const same = next.length === this.headings.length && next.every((heading, index) => heading.level === this.headings[index].level && heading.text === this.headings[index].text && heading.element === this.headings[index].element);
    if (!same) { this.headings = next; this.outlineActive(); this.requestUpdate(); }
  }
  private outlineActive() {
    const reader = (this.renderRoot as ShadowRoot).querySelector('.un-reader-scroll');
    if (!reader || !this.headings.length) return;
    const top = reader.getBoundingClientRect().top + 48;
    let selected = 0;
    for (const [index, heading] of this.headings.entries()) if (heading.element.getBoundingClientRect().top <= top) selected = index;
    if (selected !== this.activeSection) { this.activeSection = selected; this.requestUpdate(); }
  }
  private scrollSection(index: number) {
    const heading = this.headings[index]?.element, reader = (this.renderRoot as ShadowRoot).querySelector('.un-reader-scroll');
    if (!heading || !reader) return;
    reader.scrollTo({ top: Math.max(0, reader.scrollTop + heading.getBoundingClientRect().top - reader.getBoundingClientRect().top - 16), behavior: 'smooth' });
  }

  // Drawing.
  private get since() { return memory.since || 0; }
  private fresh = (item: UpdateItem | undefined) => isFresh(item, Date.now(), this.since);
  private filtered() { return Boolean(memory.query || memory.type || memory.tag || memory.source !== 'all'); }
  private tool(text: unknown, click: () => void, disabled = false, extra?: { pressed?: boolean }) {
    return html`<button class="un-tool" type="button" ?disabled=${disabled} aria-pressed=${extra?.pressed === undefined ? nothing : String(extra.pressed)} @click=${click}>${text}</button>`;
  }
  private pick(change: Partial<Pick<typeof memory, 'source' | 'type' | 'tag' | 'query'>>, close = false) {
    Object.assign(memory, change); memory.topicsOpen = false;
    if (close) this.closeDetail();
    this.applyFilters(); this.requestUpdate();
  }
  meta(item: UpdateItem) {
    const source = sourceLabel(['justmaier', 'civitaiofficial'].includes(item.source) ? 'articles' : item.source);
    return html`<span class="un-meta">${item.author && item.author !== 'Civitai' ? `${source} · ${item.author}` : source} · ${shortDate(item.publishedAt)}${this.fresh(item) ? html`<b>${tr('new')}</b>` : nothing}${item.sticky ? html`<i>${tr('pinned')}</i>` : nothing}${!item.bodyCached ? html`<i>${tr('notSaved')}</i>` : nothing}</span>`;
  }

  private headline() {
    const items = memory.catalog.items, count = items.filter(this.fresh).length, last = this.since;
    const heading = memory.loading && !items.length ? tr('reading') : count ? tr('newCount', { count }) : this.filtered() ? tr('found', { count: items.length }) : tr('nothingNew');
    const window = last ? tr('since', { date: shortDate(new Date(last).toISOString()) }) : tr('lastWeek');
    const only = [memory.source !== 'all' ? sourceLabel(memory.source) : '', memory.type, memory.tag, memory.query ? `“${memory.query}”` : ''].filter(Boolean);
    const sub = only.length
      ? html`${tr('showingOnly')} · ${only.join(' · ')} ${this.tool(tr('showEverything'), () => this.pick({ query: '', type: '', tag: '', source: 'all' }))}`
      : count ? tr('allHere', { window }) : tr('noneHere', { window });
    return html`<h1>${heading}</h1><p class="un-sub">${sub}</p>`;
  }

  private word(text: unknown, pressed: boolean, click: () => void, extra?: { expanded?: boolean }) {
    return html`<button type="button" class="un-word" aria-expanded=${extra?.expanded === undefined ? nothing : String(extra.expanded)} aria-pressed=${String(pressed)} @click=${click}>${text}</button>`;
  }

  private head() {
    const catalog = memory.catalog;
    const types = catalog.facets.types.filter(meaningfulLabel), tags = catalog.facets.tags.filter(meaningfulLabel);
    return html`<header class="un-head"><div class="un-headline"><small class="un-eyebrow">${tr('eyebrow')}</small><div>${this.headline()}</div></div>
      <div class="un-side">
        <button type="button" class="un-tool un-ratings" title=${tr('ratingsTitle')} @click=${() => openRatings()}>${tr('showing')} · ${ratingSummary(this.ratings as never)}</button>
        <nav class="un-words" aria-label=${tr('sources')}>${SOURCES.map(source => html`<button type="button" class="un-word" aria-pressed=${String(memory.source === source)}
          @click=${() => this.pick({ source, type: '', tag: '' })}>${sourceLabel(source)}<small>${sourceCount(catalog, source)}</small></button>`)}</nav>
        <form class="un-find" @submit=${(event: SubmitEvent) => { event.preventDefault(); memory.query = String(new FormData(event.target as HTMLFormElement).get('q') || ''); this.applyFilters(); this.requestUpdate(); }}>
          <input class="un-field" name="q" .value=${live(memory.query)} aria-label=${tr('find')} placeholder=${tr('findPlaceholder')} autocomplete="off" @input=${(event: InputEvent) => this.typed((event.target as HTMLInputElement).value)}>
          <span class="un-words">${types.map(type => this.word(type, memory.type === type, () => this.pick({ type: memory.type === type ? '' : type }, true)))}${tags.length
            ? this.word(memory.tag ? `${tr('topic')} · ${memory.tag}` : tr('topics'), Boolean(memory.tag), () => { memory.topicsOpen = !memory.topicsOpen; this.requestUpdate(); }, { expanded: memory.topicsOpen }) : nothing}</span>
        </form>
        <div class="un-words"><span class="un-busy" role="status">${memory.loading ? tr('readingSaved') : this.refreshing ? tr('checking') : ''}</span>${this.tool(this.refreshing ? tr('fetching') : tr('fetchNew'), () => void this.refresh(), this.refreshing)}</div>
      </div></header>`;
  }

  private typed(value: string) {
    memory.query = value;
    // The list being read for the old words stops at once; the new words are read a quarter second after typing stops.
    this.stopWatchingList(); clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => { this.applyFilters(); this.requestUpdate(); }, 250);
  }

  private topics() {
    if (!memory.topicsOpen) return nothing;
    const tags = memory.catalog.facets.tags.filter(meaningfulLabel);
    return html`<div class="un-topics"><small>${tr('topicsCount', { count: tags.length })}</small><span class="un-topic-words">${this.tool(tr('anyTopic'), () => this.pick({ tag: '' }, true), false, { pressed: !memory.tag })}${tags.map(tag =>
      this.tool(tag, () => this.pick({ tag }, true), false, { pressed: memory.tag === tag }))}</span></div>`;
  }

  private status() {
    const failed = memory.catalog.sources.filter(source => source.error), odd = memory.catalog.sources.filter(source => !source.error && source.skipped);
    if (!this.error && !failed.length && !odd.length) return nothing;
    return html`<div class="un-status">${this.error ? html`<p class="un-warn" role="alert">${this.error} ${this.tool(tr('readAgain'), () => rereadUpdates(this.listKey()))}</p>` : nothing}${failed.map(source => html`<p class="un-warn" role="alert">${sourceLabel(source.id)} · ${source.count ? tr('unreachable', { count: source.count }) : source.error} ${this.tool(tr('tryAgain'), () => void this.refresh(source.id), this.refreshing)}</p>`)}${odd.map(source => html`<p class="un-warn" role="status">${sourceLabel(source.id)} · ${tr('skipped', { count: source.skipped! })}</p>`)}</div>`;
  }

  private front() {
    const items = memory.catalog.items.filter(this.fresh);
    if (!items.length) return nothing;
    // The front page is drawn anew whenever what it shows changes, so its posts rise again (the old screen replaced it).
    const signature = items.map(item => [identity(item), item.title, item.previewUrl, item.bodyExcerpt, item.sticky, item.bodyCached].join('|')).join('\n');
    return keyed(signature, html`<div class="un-front">${items.map((item, index) => {
      const excerpt = excerptOf(item, !index);
      return html`<button type="button" class="un-a${index ? '' : ' is-hero'}${item.previewUrl ? ' has-pic' : ''}" style=${`animation-delay:${Math.min(index, 12) * 60}ms`} @click=${() => void this.read(identity(item))}>${item.previewUrl
        ? html`<span class="un-pic"><img src=${item.previewUrl} alt="" loading="lazy" decoding="async" @error=${this.hidePicture}></span>` : nothing}${this.meta(item)}<strong>${item.title}</strong>${excerpt ? html`<span class="un-excerpt">${excerpt}</span>` : nothing}</button>`;
    })}</div>`);
  }
  /** A picture that does not open hides its place. */
  private hidePicture = (event: Event) => { const image = event.target as HTMLElement; (image.closest<HTMLElement>('.un-pic') || image).hidden = true; };

  private seen() {
    const all = memory.catalog.items, items = all.filter(item => !this.fresh(item));
    if (!all.length) {
      const text = memory.loading ? tr('reading') : this.refreshing ? tr('readingCivitai') : this.filtered() ? tr('noMatch') : tr('noneSaved');
      return html`<div class="un-seen"><p class="un-empty">${text}${!memory.loading && !this.refreshing && !this.filtered() ? html` ${this.tool(tr('fetchNews'), () => void this.refresh())}` : nothing}</p></div>`;
    }
    const groups = monthGroups(items, item => item.sticky ? tr('pinned') : monthLabel(item.publishedAt));
    return html`<div class="un-seen">${items.length && items.length < all.length ? html`<p class="un-cut">${tr('seenBefore')}</p>` : nothing}${groups.map(group => html`<section><h2>${group.key}</h2><ul>${group.items.map(item =>
      html`<li><button type="button" @click=${() => void this.read(identity(item))}><strong>${item.title}</strong>${this.meta(item)}</button></li>`)}</ul></section>`)}</div>`;
  }

  private foot() {
    const catalog = memory.catalog, articles = catalog.sources.find(source => source.id === 'articles');
    const lines = [catalog.observedAt ? tr('lastChecked', { time: dateTime(catalog.observedAt) }) : '',
      articles ? tr('archived', { archived: articles.archived || 0, count: articles.count || 0 }) + (articles.archivePending ? tr('archiving', { count: articles.archivePending }) : '') : '',
      tr('offline')].filter(Boolean);
    return html`<footer class="un-foot">${lines.map(line => html`<span>${line}</span>`)}</footer>`;
  }

  render() {
    const open = Boolean(memory.selected);
    return html`<div class="un" data-read=${String(open)}><div class="un-page"><div class="un-sheet">${this.head()}${this.topics()}${this.status()}${this.front()}${this.seen()}${this.foot()}</div></div>
      ${open ? readerView({
        host: this, selected: memory.selected, detail: memory.detail, items: memory.catalog.items, reading: this.reading, detailError: this.detailError,
        fresh: this.fresh, headings: this.headings, active: this.activeSection, domain: this.domain,
        onScroll: () => this.outlineActive(), onSection: index => this.scrollSection(index), onSelect: selected => void this.read(selected),
        onTopic: (tag, isTag) => this.pick(isTag ? { tag } : { type: tag }, true), onClose: () => { this.closeDetail(); this.requestUpdate(); }, onRefetch: () => this.refreshDetail(),
      }) : nothing}</div>`;
  }
}
customElements.define('awiw-civitai-updates', CivitaiUpdates);
declare global { interface HTMLElementTagNameMap { 'awiw-civitai-updates': CivitaiUpdates } }
