// Civitai › Curate (#civitai/curate): a dark room where Civitai's pictures hang. Three distances: in front of one picture
// (walk), stepped back to see them all on one wall (wall), and further back to the street of places to look around
// (street). Rebuilt from the old screen (src/civitai-curate.js + src/civitai-curate-gallery.js, main 79c4d029): the
// distances and the keys (old K:183-199,851-868), the words over the room (K:203-232), the places' actions (new feed,
// a collection, the collections' order, ☆/★), "About this picture" (about.ts), the two windows (filters.ts, collection.ts)
// and the four questions asked in the app instead of the browser's confirm(). What is shown and how it is asked for is
// feeds.ts; the motion is gallery.ts, placed again only when the pictures or the distance change, never for the words.
import { LitElement, html, nothing, type PropertyValues } from 'lit';
import { live } from 'lit/directives/live.js';
import { collectionList, feedList, orderCollections } from '../../data/civitai-curate.ts';
import { contentRatings, visitDomain } from '../../data/civitai-settings.ts';
import type { CurateCollection, CurateFeed } from '../../data/civitai-types.ts';
import { isAbort } from '../../data/live.ts';
import type { ContentRatings } from '../../data/settings-types.ts';
import { base } from '../../parts/base.ts';
import { closeCreatorFeed, creatorFeedOpen, openCreatorFeed } from '../../parts/civitai/creator-feed.ts';
import { openRatings, ratingSummary, ratingsOpen } from '../../parts/civitai/ratings.ts';
import { toClipboard } from '../../parts/clipboard.ts';
import { controls } from '../../parts/controls.ts';
import '../../parts/progress/progress.ts';
import '../../parts/question/question.ts';
import { sideMenuEdge } from '../../parts/side-menu.ts';
import type { Question } from '../../parts/question/question.ts';
import { About } from './about.ts';
import type { CurateCollectionWindow } from './collection.ts';
import './collection.ts';
import { feeds } from './feeds.ts';
import type { CurateFilters } from './filters.ts';
import './filters.ts';
import { Gallery, type Level } from './gallery.ts';
import type { CurateContext } from './index.ts';
import { Places } from './places.ts';
import { canAskMore, emptyKind, filterCount, filterGroups, needsKey, pendingChanges } from './rules.ts';
import { curateStyles } from './styles.ts';
import { tr } from './text.ts';

type Ask = { text: string; yes: string; danger: boolean };
const QUESTIONS: Record<'switch' | 'discard' | 'remove', () => Ask> = {
  switch: () => ({ text: tr('askSwitch'), yes: tr('discard'), danger: false }),
  discard: () => ({ text: tr('askDiscard'), yes: tr('discard'), danger: false }),
  remove: () => ({ text: tr('askRemove'), yes: tr('remove'), danger: true }),
};

export class CivitaiCurate extends LitElement {
  static styles = [base, controls, curateStyles];
  static properties = { level: { state: true }, at: { state: true }, streetAt: { state: true }, ratings: { state: true }, feedItems: { state: true }, collections: { state: true },
    tick: { state: true }, results: { state: true }, about: { state: true }, windowOpen: { state: true }, order: { state: true }, orderError: { state: true }, asking: { state: true },
    libraryError: { state: true }, collectionsError: { state: true }, domain: { state: true } };
  declare context: CurateContext;
  declare level: Level;
  declare at: number | null;
  declare streetAt: string;
  declare ratings: ContentRatings | null;
  declare feedItems: CurateFeed[];
  declare collections: CurateCollection[];
  /** Counts every change of the feeds state (the words); `results` counts the pictures' changes (the room is placed again). */
  declare tick: number;
  declare results: number;
  /** The id of the picture "About this picture" is open for. */
  declare about: number | null;
  /** Which of this screen's own windows is open: the feed conditions or the collection. */
  declare windowOpen: '' | 'filters' | 'collection';
  /** The collections' order being edited in the street. */
  declare order: number[] | null;
  declare orderError: string;
  declare asking: Ask | null;
  declare libraryError: { message: string } | null;
  declare collectionsError: { message: string; auth: boolean } | null;
  declare domain: string;
  constructor() {
    super();
    Object.assign(this, { level: feeds.level, at: feeds.at, streetAt: feeds.streetAt, ratings: null, feedItems: [], collections: [], tick: 0, results: 0, about: null, windowOpen: '',
      order: null, orderError: '', asking: null, libraryError: null, collectionsError: null, domain: visitDomain.get() });
  }
  private orderBase: number[] = [];
  private places = new Places();
  private aboutHost = {
    get mode() { return feeds.mode; },
    domain: '',
    featuredImage: (image: Parameters<typeof feeds.featuredImage>[0], signal: AbortSignal) => feeds.featuredImage(image, signal),
    changed: () => { this.tick++; },
    act: (action: 'creator-feed' | 'close' | 'copy' | 'prompt' | 'local-model' | 'search', value?: string) => this.aboutAction(action, value),
  };
  private aboutPanel = new About(this.aboutHost);
  private gallery = new Gallery({
    walk: id => { this.at = id; if (this.about != null && this.about !== id) this.showAbout(id); },
    picture: (id, centred) => {
      if (this.level === 'wall') { this.at = id; this.level = 'walk'; return; }
      if (!centred) { this.at = id; if (this.about != null) this.showAbout(id); return; }
      if (this.about != null) this.closeAbout(); else this.showAbout(id);
    },
    street: key => { this.streetAt = key; },
    place: (key, centred) => { if (centred) this.enter(key); else this.streetAt = key; },
    nearEnd: () => { if (canAskMore({ cursor: feeds.cursor, busy: feeds.busy, querying: feeds.querying, partial: Boolean(feeds.result?.partial), about: this.about != null })) void feeds.task(() => feeds.loadPage(true)); },
    label: () => tr('pictureBy'),
  });
  private abort = new AbortController();
  private unwatch: (() => void)[] = [];
  private opened = false;
  private sizeWatch: ResizeObserver | null = null;

  connectedCallback() {
    super.connectedCallback();
    this.abort = new AbortController();
    const signal = this.abort.signal, screen = this;
    this.opened = false;
    feeds.attach({ get at() { return screen.at; }, set at(value) { screen.at = value; }, changed: results => this.feedsChanged(results), ask: which => this.ask(which),
      collections: () => this.collections, toast: (text, options) => this.context?.toast(text, options) });
    this.unwatch = [
      contentRatings.subscribe(({ data }) => this.ratingsChanged(data)),
      feedList.subscribe(({ data, error }) => this.feedsRead(data?.items, error)),
      collectionList.subscribe(({ data, error }) => this.collectionsRead(data?.items, error)),
      visitDomain.subscribe(domain => { this.domain = domain; }),
    ];
    // A value already read (the shell watches the ratings) is not published again to a new watcher: take it as it is.
    const list = feedList.get(), kept = collectionList.get();
    if (list.data || list.error) this.feedsRead(list.data?.items, list.error);
    if (kept.data || kept.error) this.collectionsRead(kept.data?.items, kept.error);
    this.ratingsChanged(contentRatings.get().data);
    contentRatings.refresh();
    this.ownerDocument.addEventListener('keydown', this.keydown, { signal });
    this.ownerDocument.addEventListener('keyup', this.keyup, { signal });
    globalThis.addEventListener('beforeunload', this.unload, { signal });
    // The app's windows outside this screen (creator feed, ratings): the room's light rests and the keys wait while one is open.
    globalThis.addEventListener('awiw-civitai-window', () => this.requestUpdate(), { signal });
    // The words at the left edge stand where the shell puts a page's left edge beside the floating menu: 84 px from the
    // window's left, its dock's edge (62 px) and 22 (ui/screens/side-menu).
    this.sizeWatch = new ResizeObserver(() => { const edge = sideMenuEdge(this); this.style.setProperty('--cg-clear', edge ? edge + 22 + 'px' : '0px'); });
    this.sizeWatch.observe(this);
  }
  disconnectedCallback() {
    super.disconnectedCallback();
    this.abort.abort(); this.sizeWatch?.disconnect(); this.sizeWatch = null;
    for (const stop of this.unwatch) stop(); this.unwatch = [];
    Object.assign(feeds, { level: this.level, streetAt: this.streetAt });
    this.asking = null;
    this.aboutPanel.close(); closeCreatorFeed();
    feeds.attach(null);
    this.places.stop(); this.gallery.detach();
  }
  /** What is still running (tests: nothing after leaving). */
  get running() { return { ...this.gallery.running, ...feeds.running }; }

  private feedsChanged(results: boolean) { this.tick++; if (results) this.results++; }
  private ratingsChanged(data: ContentRatings | null) {
    if (!data) return;
    this.ratings = data;
    const reset = () => { this.places.clear(); About.forget(); closeCreatorFeed(); this.closeAbout(); this.collectionWindow?.forget(); if (this.windowOpen === 'collection') this.windowOpen = ''; this.filtersWindow?.reset(); collectionList.nudge(); };
    const handled = feeds.ratingsRead(data, reset);
    if (!handled && !this.opened && data.configured) void feeds.open();
    this.opened = true;
  }
  /** Conditions that are not saved are lost when the page closes: the browser asks first. */
  private unload = (event: BeforeUnloadEvent) => { if (feeds.dirty) { event.preventDefault(); event.returnValue = ''; } };
  private feedsRead(items: CurateFeed[] | undefined, error: { message: string } | null) {
    this.libraryError = error && !items ? error : null;
    if (!items) return;
    const previous = this.feedItems; this.feedItems = items;
    feeds.feedsRead(items, previous);
  }
  private collectionsRead(items: CurateCollection[] | undefined, error: { message: string; status: number | null } | null) {
    this.collectionsError = error ? { message: error.message, auth: needsKey({ statusCode: error.status }) } : null;
    if (items) this.collections = items.filter(item => item.type === 'Image');
  }

  /** Asks one of the screen's questions (feed switch, new feed, removing a registration); Cancel, Esc or leaving is "no". */
  private async ask(which: 'switch' | 'discard' | 'remove') {
    this.asking = QUESTIONS[which]();
    await this.updateComplete;
    const question = this.renderRoot.querySelector<Question>('.cg-ask awiw-question');
    const yes = question ? await question.ask() : false;
    this.asking = null;
    return yes && this.isConnected;
  }

  // "About this picture".
  private showAbout(id: number) {
    const image = feeds.images.find(item => item.id === Number(id)); if (!image) return;
    this.at = image.id; this.level = 'walk'; this.about = image.id;
    this.aboutPanel.show(image);
    void this.updateComplete.then(() => { const aside = this.renderRoot.querySelector('.cg-about'); if (aside) aside.scrollTop = 0; });
  }
  private closeAbout() { this.aboutPanel.close(); this.about = null; }
  private aboutAction(action: 'creator-feed' | 'close' | 'copy' | 'prompt' | 'local-model' | 'search', value = '') {
    const image = this.aboutPanel.image, context = this.context;
    if (action === 'close') { this.closeAbout(); return; }
    if (!image) return;
    if (action === 'creator-feed') { openCreatorFeed(image.username, { toast: text => context.toast(text), onSaved: feed => feeds.creatorSaved(feed) }); return; }
    if (action === 'copy') { void toClipboard(String(image.prompt || '')).then(done => context.toast(done ? tr('copied') : tr('copyFailed'), { kind: done ? 'success' : 'error' })); return; }
    if (action === 'prompt') { context.openPrompt({ positive: String(image.prompt || ''), negative: image.negativePrompt ? String(image.negativePrompt) : undefined, source: `Civitai image ${image.id}` }); return; }
    if (action === 'local-model') { context.openModel(value); return; }
    const words = this.aboutPanel.searchWords(Number(value)); if (words) context.openSearch(words);
  }

  // The distances (old K:183-199).
  private setLevel(next: Level) {
    if (next !== 'walk' && this.about != null) this.closeAbout();
    if (next === 'street') { this.streetAt = feeds.currentKey(); void this.places.load(this.placeList(), feeds.currentKey(), feeds.images.length > 0, () => this.requestUpdate('results'), this.abort.signal); }
    this.level = next;
  }
  private enter(key: string) {
    if (this.about != null) this.closeAbout();
    this.level = 'wall';
    if (key === feeds.currentKey()) return;
    if (key === 'featured') void feeds.selectFeatured();
    else if (key.startsWith('feed:')) { this.filtersWindow?.reset(); void feeds.selectFeed(key.slice(5), this.feedItems); }
    else if (key.startsWith('collection:')) void feeds.selectCollection(this.collections.find(item => item.id === Number(key.slice(11))));
  }
  private back() { if (this.about != null) { this.closeAbout(); return; } if (this.level === 'walk') this.setLevel('wall'); else if (this.level === 'wall') this.setLevel('street'); }
  private closer() { if (this.about != null) { this.closeAbout(); return; } if (this.level === 'street') this.enter(this.streetAt); else if (this.level === 'wall') this.setLevel('walk'); }

  // The keys (old K:851-868): ←/→ walk, Esc and Enter come closer, Space steps back, I about this picture. Not while a window or a question is open.
  private keydown = (event: KeyboardEvent) => {
    if (event.defaultPrevented || !this.ratings?.configured || this.anyWindow || this.asking) return;
    const target = event.composedPath()[0] as HTMLElement | undefined;
    if (target?.matches?.('input,textarea,select,[contenteditable]') || target?.closest?.('dialog')) return;
    if (target !== this.ownerDocument.body && target !== this.ownerDocument.documentElement && !this.contains(target as Node) && !this.renderRoot.contains(target as Node)) return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') { if (this.gallery.step(event.key === 'ArrowLeft' ? -1 : 1)) event.preventDefault(); return; }
    if (event.key === 'Escape') { event.preventDefault(); this.closer(); return; }
    // A control pressed with the mouse keeps focus without showing it; only one reached with the keyboard keeps Enter and Space.
    const control = target?.closest?.('button,a,summary'), byKeyboard = Boolean(control?.matches(':focus-visible')), walkable = Boolean(target?.closest?.('.cg-pic,.cg-hall'));
    if (control && byKeyboard && !walkable) return;
    if (event.key === ' ') { event.preventDefault(); this.back(); }
    else if (event.key === 'Enter' && !(byKeyboard && walkable)) { event.preventDefault(); this.closer(); }
    else if ((event.key === 'i' || event.key === 'I') && this.level === 'walk') { event.preventDefault(); if (this.about != null) this.closeAbout(); else if (this.at != null) this.showAbout(this.at); }
  };
  // Space on a focused picture steps back; it must not also press the picture.
  private keyup = (event: KeyboardEvent) => {
    const target = event.composedPath()[0] as HTMLElement | undefined, control = target?.closest?.('button,a,summary');
    if (event.key === ' ' && target && this.renderRoot.contains(target) && !target.closest('dialog') && (target.closest('.cg-pic,.cg-hall') || control && !control.matches(':focus-visible'))) event.preventDefault();
  };

  // The windows.
  private get filtersWindow() { return this.renderRoot?.querySelector<CurateFilters>('awiw-curate-filters') ?? null; }
  private get collectionWindow() { return this.renderRoot?.querySelector<CurateCollectionWindow>('awiw-curate-collection') ?? null; }
  /** A window is open over the page: this screen's own, or one of the shared Civitai windows. */
  private get anyWindow() { return Boolean(this.windowOpen) || creatorFeedOpen() || ratingsOpen(); }
  private openFilters() { if (feeds.mode === 'feed') this.windowOpen = 'filters'; }
  private filtersHost = {
    act: (action: 'load' | 'save' | 'restore' | 'delete') => this.act(action),
    close: () => { this.windowOpen = ''; },
    toast: (text: string) => this.context?.toast(text),
  };
  private collectionHost = {
    registered: (item: CurateCollection) => { this.windowOpen = ''; feeds.forget(`collection:${item.id}`); this.collections = [...this.collections.filter(own => own.id !== item.id), item]; collectionList.nudge(); this.level = 'wall'; void feeds.selectCollection(item); },
    keySettings: () => { this.windowOpen = ''; this.context.navigate('settings', 'civitai'); },
    close: () => { this.windowOpen = ''; },
    collections: () => this.collections,
  };

  /** The words that act on the place (old K:823-847); each runs as one piece of work. */
  private act(action: 'load' | 'more' | 'save' | 'restore' | 'delete' | 'new' | 'remove-collection' | 'favorite' | 'save-order', value = '') {
    if (action === 'load' || action === 'restore') feeds.cancelForFilterEdit();
    if (action === 'new') {
      if (this.level === 'street') this.level = 'wall';
      void feeds.newFeed(() => { this.closeAbout(); this.filtersWindow?.reset(); this.windowOpen = 'filters'; });
      return;
    }
    if (action === 'remove-collection') { if (feeds.busy || !feeds.collection) return; void this.ask('remove').then(yes => { if (yes) void feeds.task(() => feeds.removeCollection()); }); return; }
    if (action === 'save' && !feeds.feed.name.trim()) { if (feeds.busy) return; this.openFilters(); void this.filtersWindow?.focusName(); return; }
    void feeds.task(async () => {
      if (action === 'load' || action === 'more') { if (this.windowOpen === 'filters') this.windowOpen = ''; this.closeAbout(); await feeds.loadPage(action === 'more', action === 'load'); }
      else if (action === 'save') { if (this.windowOpen === 'filters') this.windowOpen = ''; await feeds.save(); }
      else if (action === 'restore') await feeds.restore(this.feedItems.find(feed => feed.id === feeds.feed.id));
      else if (action === 'delete') { this.windowOpen = ''; await feeds.deleteFeed(); }
      else if (action === 'favorite') { const feed = this.feedItems.find(item => item.id === value); if (feed) await feeds.favorite(feed); }
      else if (action === 'save-order' && this.order) {
        this.orderError = '';
        try { const result = await orderCollections([...this.order], [...this.orderBase]); this.collections = (result.items || []).filter(item => item.type === 'Image'); this.order = null; }
        catch (error) { if (!isAbort(error)) this.orderError = (error as Error).message; }
      }
    }, { notifyFailure: action === 'save' });
  }
  // The collections' order (old K:786-803): walk to one and move it earlier or later, then save or cancel.
  private editOrder(on: boolean) {
    if (feeds.busy) return;
    if (on) { if (this.collections.length < 2) return; this.orderBase = this.collections.map(item => item.id); this.order = [...this.orderBase]; }
    else this.order = null;
    this.orderError = '';
  }
  private move(id: number, by: number) {
    if (feeds.busy || !this.order) return;
    const order = [...this.order], index = order.indexOf(id), next = index + by;
    if (index < 0 || next < 0 || next >= order.length) return;
    [order[index], order[next]] = [order[next], order[index]]; this.order = order;
  }

  private ordered() { return this.order ? this.order.map(id => this.collections.find(item => item.id === id)).filter((item): item is CurateCollection => Boolean(item)) : this.collections; }
  private placeList() {
    return this.places.list({ feeds: this.feedItems, collections: this.ordered(), unsavedFeed: feeds.draftCreated && !feeds.feed.id, here: feeds.currentKey(), images: feeds.images });
  }
  private placeTitle() { return feeds.mode === 'featured' ? tr('featured') : feeds.mode === 'collection' ? feeds.collection?.name || '' : feeds.applied?.name || feeds.feed.name || tr('unsaved'); }
  private placeSub() {
    if (feeds.mode === 'collection') return `${feeds.collection?.creator || 'Civitai'} · ${tr('imageCollection')}${feeds.collection?.itemCount != null ? ' · ' + feeds.collection.itemCount : ''}`;
    if (feeds.mode === 'feed') return tr('myFeed') + (feeds.dirty || feeds.applied?.request && 'rules' in feeds.applied.request ? ' · ' + tr('notSavedYet') : '');
    return tr('frontPage');
  }
  private tool(label: string, act: () => void, { disabled = false, on = false, key = '' } = {}) {
    return html`<button type="button" class="cg-tool ${on ? 'is-on' : ''}" ?disabled=${disabled} @click=${act}>${label}${key ? html`<kbd>${key}</kbd>` : nothing}</button>`;
  }
  private tools() {
    if (this.level === 'street') return this.order ? html`${this.tool(tr('saveOrder'), () => this.act('save-order'), { on: true })}${this.tool(tr('cancel'), () => this.editOrder(false))}`
      : html`${this.tool(tr('newFeed'), () => this.act('new'))}${this.tool(tr('addCollection'), () => { this.collectionWindow?.forget(); this.windowOpen = 'collection'; })}${this.tool(tr('reorder'), () => this.editOrder(true), { disabled: this.collections.length < 2 })}`;
    if (this.level === 'wall') {
      const count = filterCount(feeds.feed.rules);
      return html`${feeds.mode === 'feed' ? html`${this.tool(tr('filters') + (count ? ' ' + count : ''), () => this.openFilters())}${this.tool(tr('saveFeed'), () => this.act('save'))}` : nothing}${feeds.mode === 'collection' ? this.tool(tr('removeRegistration'), () => this.act('remove-collection')) : nothing}${this.tool(tr('refresh'), () => this.act('load'))}${feeds.cursor && !feeds.queryProgress && !feeds.result?.partial ? this.tool(tr('more'), () => this.act('more')) : nothing}${this.tool(tr('stepBackPlaces'), () => this.setLevel('street'), { key: 'Space' })}`;
    }
    return html`${this.tool(tr('stepBackAll'), () => this.setLevel('wall'), { key: 'Space' })}${this.tool(tr('about'), () => { if (this.about != null) this.closeAbout(); else if (this.at != null) this.showAbout(this.at); }, { disabled: this.at == null, on: this.about != null, key: 'I' })}`;
  }
  private placeActions() {
    const key = this.streetAt, feed = key.startsWith('feed:') ? this.feedItems.find(item => item.id === key.slice(5)) : null, id = key.startsWith('collection:') ? Number(key.slice(11)) : 0, order = this.order;
    if (order) return html`<div class="cg-place-actions">${id ? html`${this.tool('← ' + tr('moveEarlier'), () => this.move(id, -1), { disabled: order.indexOf(id) <= 0 })}${this.tool(tr('moveLater') + ' →', () => this.move(id, 1), { disabled: order.indexOf(id) === order.length - 1 })}`
      : html`<span>${tr('walkToMove')}</span>`}</div>`;
    return html`<div class="cg-place-actions">${this.tool(tr('goIn'), () => this.enter(this.streetAt), { on: true, key: 'Enter' })}${feed ? this.tool(feed.favorite ? '★ ' + tr('unfavorite') : '☆ ' + tr('favorite'), () => this.act('favorite', feed.id)) : nothing}</div>`;
  }
  /** The query's state under the title (old K:463-481). */
  private status() {
    const progress = feeds.queryProgress;
    if (!progress && feeds.mode === 'featured') {
      if (feeds.featuredSyncError) return html`<p class="cg-warn" role="status">${feeds.featuredSyncError}</p>`;
      const info = feeds.result?.enrichment;
      if (info?.cacheError) return html`<p class="cg-warn" role="status">${tr('cacheError')}</p>`;
      if (info?.pending) return html`<p role="status">${tr('checking', { done: info.completed ?? 0, total: info.total ?? 0 })}</p>`;
      if (info?.failed) return html`<p role="status">${tr('someMissing')}</p>`;
    }
    if (!progress) return feeds.busy ? html`<p role="status">${feeds.images.length ? tr('refreshing') : tr('loadingImages')}</p>` : nothing;
    return html`<div class="cg-progress" role="status"><awiw-progress heading=${progress.total ? tr('sources', { done: progress.completed, total: progress.total }) : tr('preparing')}
      count=${progress.previousImages ? tr('showingPrevious') : tr('sourcesArrive')} .value=${Math.min(progress.completed, progress.total)} .max=${progress.total} bar-label=${tr('sourceProgress')}></awiw-progress>
      <button type="button" class="cg-stop" @click=${() => { feeds.stop(); this.aboutPanel.resume(); }}>${tr('stop')}</button></div>`;
  }
  private notes() {
    const result = feeds.result;
    if (this.level !== 'wall' || !result || feeds.mode !== 'feed') return nothing;
    const rules = feeds.feed.rules, groups = filterGroups(rules, { creators: n => tr('filtersCreators', { n }), models: n => tr('filtersModels', { n }), bases: n => tr('filtersBases', { n }), include: n => tr('filtersInclude', { n }), exclude: n => tr('filtersExclude', { n }) });
    const summary = groups.length ? groups.join(' · ') : tr('filtersNone');
    return html`<p class="cg-note">${tr('notes', { streams: Number(result.streamCount) || 0, scanned: Number(result.scannedCount) || 0 })}${result.filteredLocally ? ' · ' + tr('notesLocal') : ''}${result.ordering === 'balanced' ? ' · ' + tr('notesBalanced') : ''}</p>
      <p class="cg-note"><span class="cg-summary" title=${summary}>${summary}</span>${pendingChanges(feeds.applied, rules) ? html`<span class="cg-pending">${tr('notApplied')}</span>` : nothing}</p>`;
  }
  private head(street: boolean) {
    const result = feeds.result, unread = feedList.get().data?.unread, key = () => this.context.navigate('settings', 'civitai');
    return html`<header class="cg-head"><small>${street ? tr('curate') : tr('lookingAt')}</small>${street ? html`<h1 class="cg-title">${tr('places')}</h1>`
      : html`<h1 class="cg-title"><button type="button" title=${tr('otherPlaces')} @click=${() => this.setLevel('street')}>${this.placeTitle()}</button></h1>`}<p class="cg-sub">${street ? tr('placesSub') : this.placeSub()}</p>
      ${street ? nothing : html`<div class="cg-status">${this.status()}</div>`}
      ${feeds.error && !street ? html`<p class="cg-warn" role="alert">${feeds.error} ${this.tool(tr('retry'), () => this.act('load'))}${feeds.errorAuth ? this.tool(tr('keySettings'), key) : nothing}</p>` : nothing}
      ${this.libraryError ? html`<p class="cg-warn" role="alert">${tr('libraryFailed')} ${this.libraryError.message} ${this.tool(tr('retryLibrary'), () => feedList.refresh())}</p>` : nothing}
      ${street && unread ? html`<p class="cg-warn" role="status">${tr('feedsUnread', unread)}</p>` : nothing}
      ${street && this.collectionsError ? html`<p class="cg-warn" role="alert">${this.collectionsError.message} ${this.tool(tr('retry'), () => collectionList.refresh())}${this.collectionsError.auth ? this.tool(tr('keySettingsShort'), key) : nothing}</p>` : nothing}
      ${street && this.orderError ? html`<p class="cg-warn" role="alert">${this.orderError}</p>` : nothing}
      ${!street && result?.stale ? html`<p class="cg-warn">${tr('staleResult')} ${result.error || ''}${needsKey(result) ? this.tool(tr('keySettings'), key) : nothing}</p>` : nothing}
      ${this.notes()}</header>`;
  }
  private empty() {
    if (this.level === 'street' || feeds.images.length || feeds.busy) return nothing;
    return html`<div class="cg-empty"><p>${tr(emptyKind({ result: feeds.result, cursor: feeds.cursor, mode: feeds.mode }))}</p><div>${!feeds.result ? this.tool(tr('browse'), () => this.act('load'), { on: true })
      : feeds.cursor ? this.tool(tr('more'), () => this.act('more'), { on: true }) : nothing}${feeds.mode === 'feed' ? this.tool(tr('chooseFilters'), () => this.openFilters()) : nothing}</div></div>`;
  }

  render() {
    if (this.ratings && !this.ratings.configured) return html`<div class="cg"><section class="cg-gate"><span class="cg-gate-icon" aria-hidden="true"></span><h2>${tr('gateTitle')}</h2><p>${tr('gateText')}</p>
      <button type="button" class="cg-gate-button" @click=${() => openRatings()}>${tr('chooseRatings')}</button></section></div>`;
    const street = this.level === 'street', about = this.about != null && this.level === 'walk';
    this.aboutHost.domain = this.domain;
    return html`<div class="cg" data-level=${this.level} data-about=${String(about)} ?data-window=${this.anyWindow}>
      <div class="cg-stage"></div>
      ${this.head(street)}${this.empty()}${about ? this.aboutPanel.render() : nothing}
      ${street ? this.placeActions() : nothing}
      <button type="button" class="cg-tool cg-ratings" title=${tr('ratingsTitle')} @click=${() => openRatings()}>${tr('showing')} · ${ratingSummary(this.ratings)}</button>
      <nav class="cg-tools" aria-label=${tr('actions')}>${this.tools()}</nav>
      <p class="cg-hint">${street ? tr('hintStreet') : this.level === 'wall' ? tr('hintWall') : tr('hintWalk')}</p>
      <div class="cg-ask">${this.asking ? html`<awiw-question ?danger=${this.asking.danger} text=${this.asking.text} yes-label=${this.asking.yes} no-label=${tr('cancel')}></awiw-question>` : nothing}</div>
      <awiw-curate-filters .feeds=${feeds} .host=${this.filtersHost} .open=${live(this.windowOpen === 'filters' && feeds.mode === 'feed')} .tick=${this.tick}></awiw-curate-filters>
      <awiw-curate-collection .host=${this.collectionHost} .open=${live(this.windowOpen === 'collection')}></awiw-curate-collection>
    </div>`;
  }
  updated(changed: PropertyValues<this>) {
    if (!['level', 'at', 'about', 'streetAt', 'results', 'feedItems', 'collections', 'order', 'ratings'].some(key => changed.has(key as keyof CivitaiCurate))) return;
    this.gallery.sync(this.renderRoot.querySelector<HTMLElement>('.cg-stage'), { level: this.level, images: feeds.images, at: this.at, about: this.about != null && this.level === 'walk',
      places: this.level === 'street' || feeds.images.length ? this.placeList() : [], streetAt: this.streetAt, setKey: feeds.viewKey() });
  }
}
customElements.define('awiw-civitai-curate', CivitaiCurate);
