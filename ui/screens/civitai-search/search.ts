// Civitai › Search (#civitai/search): one lit search line in the dark; a wall of results rises under it; a model opens
// where it stands. Rebuilt from the old search screen (2026-12-20, main da1ddde5); the classes, the layout and the timings are the old screen's
// as it was drawn. What was asked and found is kept while the page lives (the old screen was made once per page), so
// coming back shows the same wall. Searching waits for the content ratings; with none chosen the screen asks for them.
import { LitElement, html, nothing, type PropertyValues } from 'lit';
import { guard } from 'lit/directives/guard.js';
import { keyed } from 'lit/directives/keyed.js';
import { repeat } from 'lit/directives/repeat.js';
import { unsafeHTML } from 'lit/directives/unsafe-html.js';
import { DownloadFlow, readVersion } from '../../data/civitai-download.ts';
import { curateCatalog } from '../../data/civitai-curate.ts';
import { readSearchContext, searchModels } from '../../data/civitai-search.ts';
import { contentRatings, visitDomain } from '../../data/civitai-settings.ts';
import type { SearchModel, SearchQuery, SearchVersion } from '../../data/civitai-types.ts';
import { failureOf, isAbort } from '../../data/live.ts';
import { getLocale } from '../../../shared/i18n.js';
import type { ContentRatings } from '../../data/settings-types.ts';
import { base } from '../../parts/base.ts';
import { toClipboard } from '../../parts/clipboard.ts';
import { closeCreatorFeed, openCreatorFeed } from '../../parts/civitai/creator-feed.ts';
import '../../parts/civitai/download-review.ts';
import { openRatings, ratingSummary } from '../../parts/civitai/ratings.ts';
import { civitaiSheet } from '../../parts/civitai/styles.ts';
import { tr as windowWord } from '../../parts/civitai/text.ts';
import '../../parts/folder-field/folder-field.ts';
import { watchEnd } from '../../parts/scroll-end.ts';
import type { SearchContext } from './index.ts';
import { modelView } from './model.ts';
import { searchStyles } from './styles.ts';
import { tr } from './text.ts';
import { Wall } from './wall.ts';
import { baseList, cover, groupByModel, inputKind, narrowBases, ownedFile, ownedVersion, queryScale, ratioOf, RECENT_KEY, remember, storedRecent, versionsOf } from './view.ts';

const TYPES = [['', 'type-all'], ['Checkpoint', 'Checkpoint'], ['LORA', 'LoRA'], ['LoCon', 'LyCORIS'], ['TextualInversion', 'Embedding'], ['VAE', 'VAE'],
  ['Controlnet', 'ControlNet'], ['Upscaler', 'Upscaler'], ['Other', 'type-other']] as const;
const SORTS = [['Newest', 'sort-newest'], ['Most Downloaded', 'sort-downloads'], ['Highest Rated', 'sort-rated']] as const;

/** What the screen keeps while the page lives. */
export const memory = {
  q: '', type: '', creator: '', sort: '', baseModel: '', hideOwned: false,
  submitted: null as SearchQuery | null, searched: false, started: false, detail: false, descOpen: false,
  items: [] as SearchModel[], versions: [] as SearchVersion[], version: null as SearchVersion | null, cursor: null as string | number | null,
  mediaIndex: 0, fileId: 0, error: '', pendingSearch: false, pendingResubmit: false, ratingKey: '', ratings: null as ContentRatings | null,
  download: new DownloadFlow(),
};

export class CivitaiSearch extends LitElement {
  static styles = [base, civitaiSheet, searchStyles];
  declare context: SearchContext;
  private busy = false;
  private contextLoading = false;
  private contextReady = false;
  private contextError = '';
  private queued = false;
  private recent: string[] = [];
  private catalog: string[] = [];
  private baseOpen = false;
  private domain = visitDomain.get();
  private previewUrl = '';
  private generation = 0;
  private abort = new AbortController();
  private searchQuery: SearchQuery | null = null;
  private typeTimer: ReturnType<typeof setTimeout> | undefined;
  private stops: (() => void)[] = [];
  private wall: Wall | null = null;
  private end: ReturnType<typeof watchEnd> | null = null;
  private sizeWatch: ResizeObserver | null = null;
  private wallKey = 0;
  private wallIds: string[] = [];
  private bigShown: { version: SearchVersion; mediaIndex: number } | null = null;
  private resetResults = false;
  private resetDetail = false;
  private readied = false;
  private readonly onKey = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || event.defaultPrevented || !this.isConnected) return;
    if (event.composedPath().some(node => node instanceof HTMLDialogElement) || document.querySelector('dialog[open]')) return;
    if (this.baseOpen) { event.preventDefault(); this.baseOpen = false; this.requestUpdate(); return; }
    if (memory.detail) { event.preventDefault(); this.closeModel(); return; }
    if (memory.started || memory.q) {
      event.preventDefault(); memory.q = '';
      const input = this.query(); if (input) { input.value = ''; input.focus({ preventScroll: true }); }
      this.clearSearch();
    }
  };

  connectedCallback() {
    super.connectedCallback();
    this.generation++; this.abort = new AbortController();
    closeCreatorFeed();
    this.recent = storedRecent((() => { try { return localStorage.getItem(RECENT_KEY); } catch { return null; } })());
    document.addEventListener('keydown', this.onKey);
    this.stops = [
      contentRatings.subscribe(({ data }) => { if (data) this.ratingsChanged(data); }),
      visitDomain.subscribe(domain => { this.domain = domain; this.requestUpdate(); }),
      curateCatalog.subscribe(catalog => { this.catalog = catalog.bases; this.requestUpdate(); }),
      memory.download.watch(() => this.requestUpdate()),
    ];
    contentRatings.refresh();
    void this.hydrate();
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    closeCreatorFeed();
    for (const stop of this.stops) stop();
    this.stops = [];
    this.wall?.stop(); this.end?.stop(); this.sizeWatch?.disconnect(); this.end = null; this.sizeWatch = null;
    clearTimeout(this.typeTimer); this.queued = false;
    document.removeEventListener('keydown', this.onKey);
    this.generation++; this.abort.abort(); this.searchQuery = null;
    this.busy = false; this.contextLoading = false;
    memory.download.invalidate(); memory.download.folder = '';
  }

  private get configured() { return memory.ratings?.configured === true; }
  private query() { return this.renderRoot.querySelector<HTMLInputElement>('.sv-q'); }

  // Context: the model folders and the download settings, before searching or downloading.
  private async hydrate() {
    const current = this.generation;
    this.contextLoading = true; this.contextReady = false; this.contextError = ''; this.requestUpdate();
    try {
      const { sources } = await readSearchContext(this.abort.signal, tr('failed'));
      if (current !== this.generation) return;
      const download = memory.download;
      download.sources = sources; this.contextLoading = false; this.contextReady = true;
      if (download.sourceId && !sources.some(source => source.id === download.sourceId)) download.sourceId = '';
      this.requestUpdate();
      await this.startPending();
    } catch (error) {
      if (current === this.generation && !isAbort(error)) { this.contextError = failureOf(error).message; this.contextLoading = false; this.requestUpdate(); }
    }
  }

  /** A new ratings choice clears every result and asks again for the query already sent (never an unsent draft). */
  private ratingsChanged(data: ContentRatings) {
    const key = JSON.stringify([data.configured, data.mask, data.revision, data.levels]), before = memory.ratingKey;
    memory.ratings = data; memory.ratingKey = key;
    if (!before || key === before) { this.requestUpdate(); if (!before) void this.startPending(); return; }
    const hadResults = memory.searched || this.busy || memory.detail || Boolean(memory.submitted);
    if (this.searchQuery) memory.submitted = { ...this.searchQuery };
    this.searchQuery = null; this.generation++; this.abort.abort(); this.abort = new AbortController(); closeCreatorFeed();
    this.previewUrl = ''; memory.download.invalidate(); memory.download.folder = '';
    Object.assign(memory, { items: [], versions: [], version: null, cursor: null, detail: false, mediaIndex: 0, error: '' });
    this.busy = false;
    if (hadResults && memory.started && memory.submitted && this.configured) memory.pendingResubmit = true;
    this.requestUpdate();
    void this.hydrate().then(() => this.resubmit());
  }
  /** A search asked before the ratings or the context were read (another screen's openSearch, an early Enter). */
  private async startPending() {
    if (!this.configured || !this.contextReady || !memory.pendingSearch) return;
    memory.pendingSearch = false; memory.started = true;
    await this.task(() => this.search());
  }
  private resubmit() {
    if (!memory.pendingResubmit || !this.isConnected) return;
    memory.pendingResubmit = false;
    const submitted = memory.submitted;
    if (submitted && this.configured) { memory.started = true; void this.task(() => this.search(false, submitted)); }
  }

  // Searching.
  private sortNow() { return memory.sort || (memory.q.trim() ? '' : 'Newest'); }
  private wanted(): SearchQuery { return { q: memory.q, type: memory.type, username: memory.creator, sort: this.sortNow(), ...(memory.baseModel ? { base: memory.baseModel } : {}) }; }
  private same(target: SearchQuery | null) { return Boolean(target) && JSON.stringify(target) === JSON.stringify(this.wanted()); }

  private async task(run: () => Promise<void>) {
    if (this.busy || this.contextLoading || !this.configured) return;
    const current = this.generation;
    this.busy = true; memory.error = ''; this.requestUpdate();
    try { await run(); } catch (error) { if (current === this.generation && !isAbort(error)) memory.error = failureOf(error).message; }
    finally {
      if (current === this.generation) {
        this.busy = false; this.requestUpdate();
        if (this.queued) { this.queued = false; if (memory.started) void this.task(() => this.search()); }
        else void this.updateComplete.then(() => this.end?.check());
      }
    }
  }
  private launch(force = true) {
    clearTimeout(this.typeTimer);
    if (!this.configured) { if (!memory.ratings) { memory.started = true; memory.pendingSearch = true; } return; }
    if (!force && memory.started && (memory.searched && !this.busy && this.same(memory.submitted) || this.busy && this.same(this.searchQuery))) return;
    memory.started = true; memory.detail = false; memory.descOpen = false;
    if (this.contextLoading) { memory.pendingSearch = true; this.requestUpdate(); return; }
    if (this.busy) { if (!this.same(this.searchQuery)) this.queued = true; this.requestUpdate(); return; }
    this.queued = false; void this.task(() => this.search());
  }
  private async search(more = false, submitted: SearchQuery | null = null) {
    if (!this.configured) return;
    const current = this.generation, query = submitted || (more ? memory.submitted : this.wanted());
    if (!query) return;
    const asked = { ...query };
    this.searchQuery = asked;
    try {
      const result = await searchModels(query, more ? memory.cursor : null, this.abort.signal, tr('failed'));
      if (current !== this.generation || !memory.started) return;
      const items: SearchModel[] = result.versions ? groupByModel(result.versions) : result.items || [];
      // Results, their query, and the next-page cursor only advance together.
      memory.items = more ? [...new Map([...memory.items, ...items].map(item => [item.id, item])).values()] : items;
      memory.submitted = { ...query }; memory.searched = true; memory.cursor = result.nextCursor || null;
      const recent = remember(this.recent, query.q);
      if (recent) { this.recent = recent; try { localStorage.setItem(RECENT_KEY, JSON.stringify(recent)); } catch { /* Recent searches are optional. */ } }
      if (!more) {
        this.resetResults = true;
        memory.versions = result.versions || []; memory.version = memory.versions[0] || null;
        memory.download.invalidate(); memory.download.folder = '';
        memory.detail = Boolean(memory.version); memory.descOpen = false; memory.mediaIndex = 0; this.resetDetail = true;
        memory.fileId = memory.version?.files?.some(file => file.id === Number(result.fileId)) ? Number(result.fileId) : 0;
      }
    } finally { if (this.searchQuery === asked) this.searchQuery = null; }
  }
  private clearSearch() {
    clearTimeout(this.typeTimer); this.queued = false; memory.pendingSearch = false;
    Object.assign(memory, { started: false, searched: false, submitted: null, items: [], versions: [], version: null, cursor: null, detail: false, error: '', descOpen: false });
    this.resetResults = true; this.requestUpdate();
  }
  private more() {
    if (!memory.started || !memory.searched || !memory.cursor || this.busy || this.contextLoading || memory.detail || memory.error || this.queued) return;
    void this.task(() => this.search(true));
  }
  private visibleItems() { return memory.items.filter(item => !memory.hideOwned || versionsOf(item).some(version => !ownedVersion(version))); }
  private findVersion(value: string | number) {
    const id = Number(value);
    return memory.items.flatMap(versionsOf).find(version => version.id === id) || memory.versions.find(version => version.id === id);
  }

  // The open model.
  private selectVersion(value: string | number) {
    const version = this.findVersion(value);
    if (!version) return;
    const item = memory.items.find(model => model.versions?.some(entry => entry.id === version.id));
    if (item?.versions) memory.versions = item.versions;
    memory.version = version; memory.download.invalidate(); memory.download.folder = '';
    Object.assign(memory, { detail: true, descOpen: false, mediaIndex: 0, fileId: 0 });
    this.resetDetail = true; this.requestUpdate();
  }
  private closeModel() { memory.detail = false; memory.error = ''; memory.descOpen = false; this.requestUpdate(); }
  private async refreshPresence() {
    const id = memory.version!.id, current = this.generation;
    const version = await readVersion(id, this.abort.signal, 'civitai') as SearchVersion;
    if (current !== this.generation || memory.version?.id !== id) return;
    memory.version = version;
    memory.versions = memory.versions.map(entry => entry.id === id ? version : entry);
    memory.items = memory.items.map(model => ({ ...model, versions: model.versions?.map(entry => entry.id === id ? version : entry) }));
  }
  private closeReview = () => {
    const download = memory.download;
    if (download.committing) return;
    if (download.busy) download.invalidate();
    download.plan = null; download.hideNotice = false; download.error = ''; this.requestUpdate();
  };

  private act = (action: string, value: string | number = '', extra = '') => {
    const context = this.context, version = memory.version;
    if (action === 'content-ratings') { openRatings(); return; }
    if (action === 'back') { this.closeModel(); return; }
    if (action === 'desc') { memory.descOpen = !memory.descOpen; this.requestUpdate(); return; }
    if (action === 'destination') { memory.download.choose(String(value)); return; }
    if (this.busy || this.contextLoading || !this.configured) return;
    if (action === 'version') { this.selectVersion(value); return; }
    if (!version) return;
    if (action === 'file') {
      const file = version.files?.find(item => item.id === Number(value));
      if (file && (file.hashes?.SHA256 || ownedFile(file))) { memory.fileId = file.id; this.requestUpdate(); }
      return;
    }
    if (action === 'creator-feed') { openCreatorFeed(extra, { toast: text => context.toast(text) }); return; }
    if (action === 'download-settings') { this.closeReview(); context.navigate('settings', 'downloads'); return; }
    if (action === 'preview') { this.previewUrl = String(value); this.requestUpdate(); return; }
    if (action === 'media') { memory.mediaIndex = Number(value); this.requestUpdate(); return; }
    if (action === 'triggers') { context.openPrompt({ positive: version.triggerWords!.join(', '), source: version.modelName, sourceReference: { type: 'civitai', id: String(version.id) } }); return; }
    if (action === 'owned') { if (version.files?.some(file => file.ownedIds?.includes(String(value)) || file.ownedCopies?.some(copy => copy.id === value))) context.openModel(String(value)); return; }
    if (action === 'download' && !this.contextReady) return;
    void this.task(async () => {
      if (action === 'copy-hash' || action === 'copy-trigger') {
        const text = action === 'copy-hash' ? version.files?.find(file => file.id === Number(value))?.hashes?.SHA256 : version.triggerWords?.[Number(value)];
        if (!text) return;
        if (!await toClipboard(text)) { context.toast(tr(action === 'copy-hash' ? 'copyHashFailed' : 'copyFailed'), { kind: 'error' }); throw new Error(tr(action === 'copy-hash' ? 'copyHashFailed' : 'copyFailed')); }
        context.toast(tr('copied'), { kind: 'success' });
      }
      if (action === 'presence') await this.refreshPresence();
      if (action === 'download' && version.files?.some(file => file.id === Number(value) && file.hashes?.SHA256)) {
        memory.download.version = version;
        if (await memory.download.request(Number(value))) context.toast(windowWord('started'));
      }
    });
  };

  // Typing.
  private typed(event: InputEvent) {
    const input = event.target as HTMLInputElement;
    memory.q = input.value; this.fitQuery(); this.requestUpdate();
    clearTimeout(this.typeTimer);
    const value = memory.q.trim();
    if (!value) { if (memory.started) this.clearSearch(); return; }
    // Typing a name searches by itself after a short pause; an exact address waits for Enter.
    if (value.length >= 2 && inputKind(value) === 'name') this.typeTimer = setTimeout(() => this.launch(false), 700);
  }
  private fitQuery() {
    const input = this.query();
    if (!input) return;
    const scale = memory.started ? '' : queryScale(input.value.length);
    input.style.fontSize = scale ? `calc(var(--sv-q) * ${scale})` : '';
  }
  private submit(event: SubmitEvent) { event.preventDefault(); this.baseOpen = false; this.launch(); }
  private field(key: 'creator' | 'baseModel', event: Event) {
    memory[key] = (event.target as HTMLInputElement).value;
    if (event.type === 'input') { if (key === 'baseModel') { this.baseOpen = true; this.requestUpdate(); } return; }
    if (memory.started) this.launch(false);
  }
  private pickWord(kind: 'type' | 'sort', value: string) { memory[kind] = value; if (memory.started) this.launch(false); else this.requestUpdate(); }
  private pickBase(value: string) {
    memory.baseModel = value; this.baseOpen = false;
    const input = this.renderRoot.querySelector<HTMLInputElement>('.sv-base input');
    if (input) { input.value = value; input.blur(); }
    if (memory.started) this.launch(false);
    this.requestUpdate();
  }
  private baseBlur() {
    setTimeout(() => { if (this.isConnected && (this.renderRoot as ShadowRoot).activeElement?.matches('.sv-base input') !== true && this.baseOpen) { this.baseOpen = false; this.requestUpdate(); } }, 120);
  }

  // Drawing.
  private tool(label: unknown, click: () => void, extra: { disabled?: boolean; title?: string; className?: string } = {}) {
    return html`<button type="button" class="sv-tool${extra.className ? ' ' + extra.className : ''}" ?disabled=${Boolean(extra.disabled)} title=${extra.title ?? nothing} @click=${click}>${label}</button>`;
  }
  private word(label: string, pressed: boolean, click: () => void) {
    return html`<button type="button" class="sv-word" aria-pressed=${String(pressed)} @click=${click}>${label}</button>`;
  }
  private help() {
    const exact = memory.q.trim() && inputKind(memory.q) !== 'name';
    const first = exact ? html`<span class="sv-seen">${tr('looksExact')}</span> ${tr('enterOpens')}` : unsafeHTML(tr('helpFirst'));
    return html`<span>${first}</span><span>${unsafeHTML(tr('helpEmpty'))}</span>${this.recent.length ? html`<span class="sv-recent">${tr('recent')}${this.recent.slice(0, 4).map(query =>
      this.tool(query, () => { memory.q = query; const input = this.query(); if (input) input.value = query; this.launch(); }, { title: query }))}</span>` : nothing}`;
  }
  private stateLine() {
    if (this.contextError) return html`<span class="sv-warn" role="alert">${tr('contextFailed')} ${this.contextError}</span>${this.tool(tr('tryAgain'), () => void this.hydrate(), { disabled: this.busy || this.contextLoading })}`;
    if (memory.error && !memory.download.plan) return html`<span class="sv-warn" role="alert">${memory.error}</span>`;
    if (this.busy || this.contextLoading || this.queued) return html`<span>${memory.searched && !this.queued ? tr('working') : tr('searching')}</span>`;
    if (!memory.searched) return nothing;
    const count = this.visibleItems().length, hidden = memory.items.length - count;
    return html`<span>${memory.submitted?.q ? tr('found', { count }) : tr('newest', { count })}${hidden ? ` · ${tr('hidden', { count: hidden })}` : ''}${memory.cursor ? ` · ${tr('more')}` : ''}</span>`;
  }
  private bases() {
    const all = this.catalog.length ? this.catalog : [...new Set(memory.items.flatMap(versionsOf).map(item => item.baseModel).filter((base): base is string => Boolean(base)))].sort();
    const { chosen, narrowed, list } = narrowBases(all, memory.baseModel);
    const word = (value: string, label: string) => html`<button type="button" class="sv-word" role="option" aria-selected=${String(chosen === value)} aria-pressed=${String(chosen === value)}
      @click=${() => this.pickBase(value)}>${label}</button>`;
    return html`<small>${narrowed ? tr('baseOf', { count: list.length, all: all.length }) : tr('baseAll', { all: all.length })}</small><span class="sv-bases-words">${narrowed ? nothing : word('', tr('baseAny'))}${list.map(base => word(base, base))}</span>${list.length ? nothing : html`<em>${tr('baseNone')}</em>`}`;
  }
  private tile(version: SearchVersion, versions: SearchVersion[]) {
    const media = version.images?.find(image => cover(image)), owned = ownedVersion(version);
    const notice = version.previewStatus === 'filtered' ? tr('filtered') : version.previewStatus === 'unrated' ? tr('unrated') : tr('noPreview');
    return html`<button type="button" class="sv-tile" data-value=${version.id} data-model-id=${String(version.modelId || version.id)} data-r=${ratioOf(media)} @click=${() => this.act('version', version.id)}><span class="sv-ph">${media
      ? html`<img class="on" src=${cover(media)!} alt="" loading="lazy" decoding="async"><img alt="" decoding="async">` : html`<span class="sv-nopic">${notice}</span>`}</span><strong>${version.modelName || version.name}</strong><small>${[version.creator || 'Civitai', version.type, baseList(versions, count => tr('baseMore', { count })) || version.baseModel].filter(Boolean).join(' · ')}${owned
      ? html` · <b>${tr('inLibrary')}</b>` : nothing}</small></button>`;
  }
  private wallView() {
    const items = this.visibleItems();
    if (!items.length) return memory.searched && !this.busy ? html`<p class="sv-none"><strong>${tr('nothing')}</strong>${tr('loosen')}</p>` : nothing;
    // More results join the end of the wall: tiles already shown stay (no replayed rise); a new search replaces them all.
    const ids = items.map(item => String(versionsOf(item)[0].modelId || item.id));
    const sameStart = this.wallIds.length > 0 && ids.length >= this.wallIds.length && this.wallIds.every((id, index) => id === ids[index]);
    if (!sameStart && ids.join() !== this.wallIds.join()) this.wallKey++;
    this.wallIds = ids;
    return keyed(this.wallKey, html`${repeat(items, item => String(item.id), item => {
      const versions = versionsOf(item);
      // A tile already drawn is not drawn again while its model, the hide-owned choice and the language stay the same
      // (a wall of 300 tiles otherwise redraws every tile at each page).
      return guard([item, memory.hideOwned, getLocale()], () => this.tile(versions.find(version => !memory.hideOwned || !ownedVersion(version)) || versions[0], versions));
    })}`);
  }
  private bigView() {
    const shown = this.bigShown;
    if (!shown) return nothing;
    const images = shown.version.images || [], media = images[shown.mediaIndex] || images[0];
    if (!media || !(cover(media) || media.videoUrl || media.url)) {
      const status = shown.version.previewStatus;
      return html`<span class="sv-nopic">${status === 'filtered' ? tr('filtered') : status === 'unrated' ? tr('unrated') : tr('noPreview')}</span>`;
    }
    if (media.type === 'video') return html`<video controls playsinline loop preload="metadata" poster=${cover(media) || nothing} src=${media.videoUrl || media.url || ''}></video>`;
    return html`<button type="button" aria-label=${tr('larger')} @click=${() => this.act('preview', media.url || media.previewUrl || '')}><img src=${media.previewUrl || ''} alt=${shown.version.modelName || ''}></button>`;
  }

  protected willUpdate() {
    const open = Boolean(memory.detail && memory.version);
    if (open) this.bigShown = { version: memory.version!, mediaIndex: memory.mediaIndex };
  }

  render() {
    const ratings = memory.ratings;
    if (ratings && !ratings.configured) {
      return html`<div class="sv sv-gate"><div><small class="sv-eyebrow">${tr('eyebrow')}</small><h2>${tr('gateTitle')}</h2><p>${tr('gateText')}</p>${this.tool(tr('chooseRatings'), () => openRatings())}</div></div>`;
    }
    const open = Boolean(memory.detail && memory.version), download = memory.download, busy = this.busy || this.contextLoading;
    const dialogOpen = Boolean(this.previewUrl || download.plan);
    const sorts = memory.q.trim() ? [['', 'sort-best'] as const, ...SORTS] : SORTS;
    return html`<div class="sv" data-idle=${String(!memory.started)} data-open=${String(open)} data-typing=${String(Boolean(memory.q.trim()))} data-dialog=${String(dialogOpen)}
        @mouseover=${(event: MouseEvent) => { const node = (event.target as Element).closest?.<HTMLElement>('.sv-tile') || null; if (node !== this.wall?.hovered) this.wall?.startHover(node, Boolean(memory.detail)); }}
        @mouseleave=${() => this.wall?.stopHover()}>
      <div class="sv-lamp" aria-hidden="true"><i class="sv-beam"></i><i class="sv-pool"></i></div>
      <div class="sv-wall"><div class="sv-inner">${this.wallView()}</div></div>
      <button type="button" class="sv-veil" tabindex="-1" aria-label=${tr('close')} @click=${() => this.closeModel()}></button>
      <form class="sv-head" autocomplete="off" @submit=${this.submit}><small class="sv-eyebrow">${tr('eyebrow')}</small>
        <input class="sv-q" aria-label=${tr('search')} placeholder=${tr('placeholder')} .value=${memory.q} spellcheck="false" autocomplete="off" @input=${this.typed}>
        <div class="sv-words"><span class="sv-group" role="group" aria-label=${tr('types')}>${TYPES.map(([value, label]) => this.word(label.startsWith('type-') ? tr(label) : label, memory.type === value, () => this.pickWord('type', value)))}</span>
          <span class="sv-group sv-more"><span class="sv-base"><input class="sv-field" .value=${memory.baseModel} placeholder=${tr('anyBase')} aria-label=${tr('baseModel')} aria-haspopup="listbox"
              @focus=${() => { if (!this.baseOpen) { this.baseOpen = true; this.requestUpdate(); } }} @blur=${() => this.baseBlur()} @input=${(event: Event) => this.field('baseModel', event)} @change=${(event: Event) => this.field('baseModel', event)}>
            <span class="sv-bases" role="listbox" aria-label=${tr('baseModels')} ?hidden=${!(this.baseOpen && memory.started && !memory.detail)} @mousedown=${(event: Event) => event.preventDefault()}>${this.baseOpen && memory.started && !memory.detail ? this.bases() : nothing}</span></span>
            <input class="sv-field" .value=${memory.creator} placeholder=${tr('anyCreator')} aria-label=${tr('creator')} @input=${(event: Event) => this.field('creator', event)} @change=${(event: Event) => this.field('creator', event)}></span>
          <span class="sv-group sv-more">${sorts.map(([value, label]) => this.word(tr(label), this.sortNow() === value, () => this.pickWord('sort', value)))}${this.word(tr('hideOwned'), memory.hideOwned, () => { memory.hideOwned = !memory.hideOwned; this.requestUpdate(); void this.updateComplete.then(() => this.end?.check()); })}</span></div>
        <p class="sv-help">${this.help()}</p></form>
      <p class="sv-state" role="status">${this.stateLine()}</p>
      ${this.tool(`${tr('showing')} · ${ratingSummary(ratings)}`, () => openRatings(), { title: tr('ratingsTitle'), className: 'sv-ratings' })}
      <figure class="sv-big" hidden>${this.bigView()}</figure>
      <aside class="sv-model" aria-label=${tr('details')}>${open ? modelView({
        version: memory.version!, versions: memory.versions, mediaIndex: memory.mediaIndex, fileId: memory.fileId, descOpen: memory.descOpen, busy, contextReady: this.contextReady,
        domain: this.domain, destination: download.destinationText, sources: download.sources.map(({ name, path }) => ({ name, path })), chooseFolder: this.context?.chooseFolder ?? null, act: this.act,
      }) : nothing}</aside>
      ${this.previewUrl ? html`<dialog class="sv-preview" aria-label=${tr('preview')} @close=${() => { this.previewUrl = ''; this.requestUpdate(); }}><button type="button" aria-label=${tr('close')}
        @click=${(event: Event) => (event.currentTarget as HTMLElement).closest('dialog')!.close()}><img src=${this.previewUrl} alt=""></button></dialog>` : nothing}
      ${download.plan ? html`<dialog class="sv-sheet" @cancel=${(event: Event) => { event.preventDefault(); this.closeReview(); }} @awiw-cancel=${this.closeReview}
        @awiw-started=${() => { this.context.toast(windowWord('started')); this.closeReview(); }} @awiw-settings=${() => { this.closeReview(); this.context.navigate('settings', 'downloads'); }}>
        <awiw-civitai-download-review heading .flow=${download} .chooseFolder=${this.context?.chooseFolder ?? null}></awiw-civitai-download-review></dialog>` : nothing}</div>`;
  }

  protected firstUpdated() { if (!this.readied) { this.readied = true; this.context?.ready(); } }

  protected updated(changed: PropertyValues) {
    super.updated(changed);
    const root = this.renderRoot as ShadowRoot, wallNode = root.querySelector<HTMLElement>('.sv-wall');
    if (!wallNode) { this.wall?.stop(); this.wall = null; this.end?.stop(); this.end = null; this.sizeWatch?.disconnect(); this.sizeWatch = null; return; }
    const open = Boolean(memory.detail && memory.version);
    if (!this.wall) {
      this.wall = new Wall(root, id => this.findVersion(id), () => { this.bigShown = null; this.requestUpdate(); });
      this.end = watchEnd(wallNode, { margin: 700, onEnd: () => this.more() });
      this.sizeWatch = new ResizeObserver(() => this.wall?.layout(Boolean(memory.detail && memory.version)));
      this.sizeWatch.observe(wallNode);
      const query = this.query(), active = document.activeElement;
      if (query && (!active || active === document.body)) query.focus({ preventScroll: true });
    }
    if (this.resetResults) { this.resetResults = false; wallNode.scrollTop = 0; }
    const chosen = open ? String(memory.version!.modelId || memory.version!.id) : '';
    for (const node of root.querySelectorAll<HTMLElement>('.sv-tile')) node.classList.toggle('is-sel', node.dataset.modelId === chosen);
    const query = this.query();
    if (query && query.value !== memory.q && root.activeElement !== query) query.value = memory.q;
    this.fitQuery();
    const signature = this.wallKey + ':' + this.wallIds.join() + ':' + memory.hideOwned;
    if (signature !== this.laidOut) { this.laidOut = signature; this.wall.stopHover(); this.wall.layout(open); }
    if (this.resetDetail) { this.resetDetail = false; const scroll = root.querySelector('.sv-model-scroll'); if (scroll) scroll.scrollTop = 0; }
    this.wall.paintBig(open ? this.bigShown : null);
    const preview = root.querySelector<HTMLDialogElement>('.sv-preview');
    if (preview && !preview.open) preview.showModal();
    const sheet = root.querySelector<HTMLDialogElement>('.sv-sheet');
    if (sheet && !sheet.open) sheet.showModal();
  }
  private laidOut = '';
}
customElements.define('awiw-civitai-search', CivitaiSearch);
declare global { interface HTMLElementTagNameMap { 'awiw-civitai-search': CivitaiSearch } }
