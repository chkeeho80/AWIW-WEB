// What Curate shows and how it is asked for (the old screen's state and its queries, src/civitai-curate.js:22-46,
// 370-606,652-720, moved line by line with the same conditions and times). One place at a time: the featured pictures
// (a page asked of Civitai, its details filled in by the server and read once a second), a feed (a background job on the
// server read again every 0.65–1 s, partial pages shown as they come, a refresh keeping the previous pictures until done,
// cancelled with DELETE), or a collection. Each place's view is kept (24 places) so going back shows it at once. The
// state lives in the module while the app stays open, as the old screen's did (a new app opens on the featured pictures);
// the screen element watches it through `owner` and is told whether the pictures or only the words changed.
import { cachedPage, cancelQuery as cancelRemote, queryCollection, queryFeatured, readFeaturedImage, readFeaturedSync, readQuery, removeCollection, removeFeed, saveFeed, selectFeed as tellSelection, setFeedFavorite, startQuery } from '../../data/civitai-curate.ts';
import type { CurateCollection, CurateFeed, CurateImage, CuratePage, CurateQueryJob } from '../../data/civitai-types.ts';
import { isAbort } from '../../data/live.ts';
import type { ContentRatings } from '../../data/settings-types.ts';
import { blankFeed, draftOf, enrichmentOf, KeptViews, needsKey, pollGap, SYNC_GAP, SYNC_LIFE, SYNC_PAGES, SYNC_POLLS, type Applied, type FeedDraft } from './rules.ts';
import { tr } from './text.ts';

type Mode = 'featured' | 'feed' | 'collection';
type Progress = { completed: number; total: number; previousImages: boolean };
type View = { at: number | null; images: CurateImage[]; result: CuratePage | null; cursor: CuratePage['nextCursor']; applied: Applied | null; featuredPages: SyncPage[]; incomplete: boolean };
type SyncPage = { id: string; result: CuratePage; signature: string; polls: number; expires: number; stopped?: boolean };
type Waiting = { timer: ReturnType<typeof setTimeout> | null; wake: (() => void) | null };
type Query = Waiting & { generation: number; request: AbortController; jobId: string; canceled: boolean; resultSignature?: string };
type Sync = Waiting & { generation: number; request: AbortController };
/** What the screen element gives the state: where you stand, and being told of changes. */
type Owner = {
  at: number | null;
  /** results: the pictures changed (the room is placed again); otherwise only the words. */
  changed(results: boolean): void;
  /** The questions asked before throwing away unsaved conditions. */
  ask(which: 'switch' | 'discard'): Promise<boolean>;
  collections(): CurateCollection[];
  toast(text: string, options?: { kind?: string }): void;
};
const abortError = () => new DOMException('The screen changed before the reply arrived.', 'AbortError');
const ratingsKey = (prefs: ContentRatings | null) => prefs ? JSON.stringify({ configured: prefs.configured === true, mask: Number(prefs.mask) || 0, revision: Number(prefs.revision) || 0, levels: [...(prefs.levels || [])] }) : '';

export class Feeds {
  mode: Mode = 'featured';
  feed: FeedDraft = blankFeed();
  dirty = false; draftCreated = false;
  collection: CurateCollection | null = null;
  images: CurateImage[] = []; result: CuratePage | null = null; cursor: CuratePage['nextCursor'] = null; applied: Applied | null = null;
  busy = false; error = ''; errorAuth = false;
  queryProgress: Progress | null = null; queryInterrupted = false;
  featuredPages: SyncPage[] = []; featuredSyncError = '';
  loaded = false;
  /** The screen's level and place in the street, kept with the rest while the app stays open. */
  level: 'walk' | 'wall' | 'street' = 'walk'; at: number | null = null; streetAt = 'featured';
  private ratings: string = ''; configured = false; private ratingsReload = false;
  private views = new KeptViews<View>();
  private epoch = 0; private requests = new AbortController();
  private activeQuery: Query | null = null; private featuredSync: Sync | null = null;
  private owner: Owner | null = null;

  /** The screen came (owner) or went (null): leaving stops every request, the query is cancelled, the view kept. */
  attach(owner: Owner | null) {
    if (!owner && this.owner) { this.at = this.owner.at; this.cancelQuery(); this.stopFeaturedSync(); this.rememberView(); this.epoch++; this.requests.abort(); this.busy = false; }
    this.owner = owner;
    if (owner) { this.requests = new AbortController(); owner.at = this.at; }
  }
  private get at_(): number | null { return this.owner ? this.owner.at : this.at; }
  /** Still running (tests: nothing after leaving). */
  get running() { return { query: Boolean(this.activeQuery), sync: Boolean(this.featuredSync) }; }
  get querying() { return Boolean(this.activeQuery); }
  private paint(results = false) { this.owner?.changed(results); }

  viewKey() { return this.mode === 'featured' ? 'featured' : this.mode === 'collection' ? `collection:${this.collection?.id}` : `feed:${this.feed.id || 'draft'}`; }
  /** The place's key in the street ('feed:' for an unsaved feed). */
  currentKey() { return this.mode === 'featured' ? 'featured' : this.mode === 'collection' ? `collection:${this.collection?.id}` : `feed:${this.feed.id || ''}`; }
  forget(key: string) { this.views.forget(key); }
  rememberView() {
    this.views.keep(this.viewKey(), { at: this.at_, images: this.images, result: this.result, cursor: this.cursor, applied: this.applied, featuredPages: this.mode === 'featured' ? this.featuredPages : [], incomplete: Boolean(this.activeQuery) || this.queryInterrupted });
  }
  clearView() {
    this.setAt(null); this.queryInterrupted = false; this.featuredSyncError = ''; this.featuredPages = []; this.images = []; this.result = null; this.cursor = null; this.applied = null; this.error = ''; this.errorAuth = false;
  }
  private setAt(at: number | null) { this.at = at; if (this.owner) this.owner.at = at; }
  /** Shows the kept view of the place; true when it is complete (nothing to ask). */
  private restoreView() {
    const saved = this.views.get(this.viewKey()); if (!saved) return false;
    if (this.mode === 'feed' && !this.dirty && this.feed.id && saved.applied?.revision !== this.feed.revision) { this.views.forget(this.viewKey()); return false; }
    Object.assign(this, { images: saved.images, result: saved.result, cursor: saved.cursor, applied: saved.applied, featuredPages: saved.featuredPages || [], queryInterrupted: Boolean(saved.incomplete) });
    this.setAt(saved.at ?? null);
    return Boolean(saved.result && !saved.result.partial && !saved.incomplete);
  }
  resetRequests() { this.cancelQuery(); this.stopFeaturedSync(); this.epoch++; this.requests.abort(); this.requests = new AbortController(); this.busy = false; }

  /** Runs one piece of work at a time; its failure is the line under the title (old K:498-502). */
  async task(work: () => Promise<void>, { notifyFailure = false } = {}) {
    if (this.busy || !this.configured) return;
    const generation = this.epoch; this.busy = true; this.error = ''; this.errorAuth = false; this.paint();
    try { await work(); } catch (error) {
      if (generation === this.epoch && !isAbort(error)) { this.error = (error as Error).message; this.errorAuth = needsKey(error); if (notifyFailure) this.owner?.toast(this.error, { kind: 'error' }); }
    } finally { if (generation === this.epoch) { this.busy = false; this.paint(true); } }
  }
  /** A reply that comes after the place changed is thrown away (old api isCurrent). */
  private async current<T>(reply: Promise<T>, generation = this.epoch) { const value = await reply; if (generation !== this.epoch) throw abortError(); return value; }

  private putPage(result: CuratePage, more = false, applied: Applied | null = null) {
    if (this.mode === 'collection' && result.collection?.id === this.collection?.id) this.collection = { ...this.collection!, ...result.collection };
    const images = more ? [...this.images, ...(result.items || [])] : result.items || [];
    this.images = [...new Map(images.map(image => [image.id, image])).values()]; this.applied = applied; this.result = result; this.cursor = result.nextCursor;
    if (!this.images.some(image => image.id === this.at_)) this.setAt(this.images[0]?.id ?? null);
  }

  /** Asks the place's pictures: a next page (more), or again from the start; a refresh asks Civitai again (old K:511-571). */
  async loadPage(more = false, refresh = false) {
    if (!this.configured || more && !this.cursor) return;
    this.ratingsReload = false;
    const signal = this.requests.signal;
    if (this.mode === 'featured') {
      if (!more) this.stopFeaturedSync(); this.featuredSyncError = '';
      const result = await this.current(queryFeatured({ limit: 24, ...(more ? { cursor: this.cursor } : {}), ...(refresh ? { refresh: true } : {}) }, signal));
      this.putPage(result, more); this.watchFeaturedPage(result, more); this.rememberView(); return;
    }
    if (this.mode === 'collection') {
      const result = await this.current(queryCollection(this.collection!.id, { limit: 24, ...(more ? { cursor: this.cursor } : {}), ...(refresh ? { refresh: true } : {}) }, signal));
      this.putPage(result, more); this.rememberView(); return;
    }
    const applied: Applied = more ? this.applied! : { ...structuredClone(this.feed), request: this.feed.id && !this.dirty ? { feedId: this.feed.id } : { rules: structuredClone(this.feed.rules) } };
    const baseImages = more ? [...this.images] : [], previousImages = this.images.length > 0;
    const query: Query = { generation: this.epoch, request: new AbortController(), jobId: '', canceled: false, timer: null, wake: null };
    this.activeQuery = query; this.queryInterrupted = false; this.queryProgress = { completed: 0, total: 0, previousImages: !more && previousImages };
    this.paint();
    const live = () => this.activeQuery === query && !query.canceled && query.generation === this.epoch;
    const applyResult = (result: CuratePage, partial: boolean) => {
      // A refresh keeps the previous complete page until the new order is settled; Load more merges each snapshot with the original page.
      if (partial && previousImages && !more) return false;
      const signature = JSON.stringify([partial, result]);
      if (signature === query.resultSignature) return false;
      query.resultSignature = signature;
      this.putPage({ ...result, items: [...baseImages, ...(result.items || [])], partial, nextCursor: partial ? null : result.nextCursor }, false, applied);
      return true;
    };
    try {
      let response: CurateQueryJob = await startQuery({ ...applied.request, limit: 24, background: true, ...(refresh ? { refresh: true } : {}), ...(more ? { cursor: this.cursor } : {}) }, query.request.signal);
      let polls = 0;
      while (true) {
        if (!live()) { if (response.jobId) cancelRemote(response.jobId); return; }
        if (!response.jobId) { applyResult(response as CuratePage, false); break; } // Older servers and cached fixtures.
        query.jobId = response.jobId;
        this.queryProgress = { completed: Math.max(0, Number(response.progress?.completed) || 0), total: Math.max(0, Number(response.progress?.total) || 0), previousImages: !more && previousImages };
        if (response.status === 'failed') {
          throw Object.assign(new Error(typeof response.error === 'string' ? response.error : response.error?.message || tr('feedFailed')), { statusCode: response.errorStatus || response.statusCode });
        }
        const partial = response.status !== 'done';
        const changed = response.result ? applyResult(response.result, partial) : false;
        if (!partial) { if (!response.result) throw new Error(tr('feedNoResult')); break; }
        this.paintBackground(changed);
        await this.wait(query, pollGap(polls++));
        if (!live()) return;
        response = await readQuery(query.jobId, query.request.signal);
      }
    } catch (error) {
      if (live() && query.jobId) cancelRemote(query.jobId);
      throw error;
    } finally {
      if (this.activeQuery === query) { this.activeQuery = null; this.queryProgress = null; this.rememberView(); }
    }
  }
  private paintBackground(results = false) { this.paint(results); }
  private wait(waiting: Waiting, delay: number) {
    return new Promise<void>(resolve => { waiting.wake = resolve; waiting.timer = setTimeout(() => { waiting.timer = null; waiting.wake = null; resolve(); }, delay); });
  }
  /** Stops the feed query here and on the server (DELETE); the pictures so far stay (old K:451-456). */
  cancelQuery() {
    const query = this.activeQuery; if (!query) return;
    this.activeQuery = null; this.queryProgress = null; this.queryInterrupted = true; query.canceled = true;
    query.request.abort(); if (query.timer) clearTimeout(query.timer); query.wake?.();
    if (query.jobId) cancelRemote(query.jobId);
  }
  /** "Stop": cancels everything on its way (old K:780). */
  stop() { this.resetRequests(); this.paint(true); }
  /** A condition was edited while the query ran: it stops, without counting as interrupted (old K:494-497). */
  cancelForFilterEdit() { if (!this.activeQuery) return; this.resetRequests(); this.queryInterrupted = false; this.paint(true); }

  // The featured pictures' details, filled in by the server and read once a second per page (old K:376-450).
  private stopFeaturedSync() { const sync = this.featuredSync; if (!sync) return; this.featuredSync = null; sync.request.abort(); if (sync.timer) clearTimeout(sync.timer); sync.wake?.(); }
  private featuredProgress() {
    if (!this.result) return;
    this.result = { ...this.result, enrichment: enrichmentOf(this.images, this.result.enrichment, this.featuredPages.find(page => page.result.enrichment?.cacheError)?.result.enrichment!.cacheError || null) };
  }
  private failFeaturedPage(page: SyncPage) {
    page.stopped = true;
    const ids = new Set((page.result.items || []).map(image => image.id));
    for (const image of this.images) if (ids.has(image.id) && image.enrichmentStatus === 'pending') image.enrichmentStatus = 'failed';
    this.featuredSyncError = tr('syncFailed');
  }
  watchFeaturedPage(page?: CuratePage, more = false) {
    this.stopFeaturedSync();
    if (page) {
      if (!more) this.featuredPages = [];
      if (page.syncId) this.featuredPages = [...this.featuredPages.filter(saved => saved.id !== page.syncId), { id: page.syncId, result: page, signature: JSON.stringify(page), polls: 0, expires: Date.now() + SYNC_LIFE }].slice(-SYNC_PAGES);
    }
    if (this.mode !== 'featured') return;
    const pendingPages = () => this.featuredPages.filter(saved => !saved.stopped && saved.result.enrichment?.pending);
    for (const saved of pendingPages()) if (saved.result.enrichment!.status === 'idle') this.failFeaturedPage(saved);
    this.featuredProgress();
    if (!pendingPages().length) return;
    const sync: Sync = { generation: this.epoch, request: new AbortController(), timer: null, wake: null };
    this.featuredSync = sync;
    const live = () => this.featuredSync === sync && sync.generation === this.epoch && this.mode === 'featured' && Boolean(this.owner);
    const failed = (saved: SyncPage) => { this.failFeaturedPage(saved); this.featuredProgress(); this.paint(true); this.rememberView(); };
    // The server shares bounded image work across clients: leaving stops these reads without cancelling its preparation.
    void (async () => {
      try {
        while (live() && pendingPages().length) {
          for (const saved of pendingPages()) {
            if (!live()) return;
            if (saved.polls >= SYNC_POLLS || Date.now() >= saved.expires) { failed(saved); continue; }
            await this.wait(sync, SYNC_GAP);
            if (!live()) return;
            try {
              saved.polls++;
              const result = await readFeaturedSync(saved.id, sync.request.signal);
              if (!live()) return;
              if (result.syncId !== saved.id) throw new Error('The image information page changed.');
              const signature = JSON.stringify(result);
              saved.result = result;
              if (signature === saved.signature) continue;
              saved.signature = signature;
              const fresh = new Map((result.items || []).map(image => [image.id, image]));
              this.images = this.images.map(image => { const next = fresh.get(image.id); if (!next) return image; Object.assign(image, next, { previewUrl: image.previewUrl || next.previewUrl }); return image; });
              if (result.enrichment?.pending && result.enrichment.status === 'idle') this.failFeaturedPage(saved);
              this.featuredProgress(); this.paint(true); this.rememberView();
            } catch (error) { if (!live() || isAbort(error)) return; failed(saved); }
          }
        }
      } catch (error) { if (live() && !isAbort(error)) { this.featuredSyncError = tr('syncFailed'); this.paint(); } }
      finally { if (this.featuredSync === sync) this.featuredSync = null; }
    })();
  }

  /** The details of one featured picture for "About this picture" (old K:351-369); the picture keeps its delivered preview. */
  async featuredImage(image: CurateImage, signal: AbortSignal) {
    const data = await readFeaturedImage(image.id, signal);
    if (data.image?.id !== image.id) throw new Error(tr('detailsMismatch'));
    Object.assign(image, { ...data.image, previewUrl: image.previewUrl || data.image.previewUrl, width: data.image.width || image.width, height: data.image.height || image.height }, { enrichmentStatus: data.image.enrichmentStatus || 'complete' });
  }

  /** The place's page kept from last time (old K:572-580). */
  private async keptPage() {
    const which = this.mode === 'featured' ? { featured: true as const } : this.mode === 'collection' ? { collection: this.collection!.id } : this.feed.id ? { feed: this.feed.id } : null;
    if (!which) return false;
    try {
      const result = await this.current(cachedPage(which, this.requests.signal)); if (!result) return false;
      this.putPage(result, false, this.mode !== 'feed' ? null : { ...structuredClone(this.feed), request: { feedId: this.feed.id! } }); this.paint(true); return true;
    } catch (error) { if (isAbort(error)) throw error; return false; }
  }

  // Going to a place (old K:581-607).
  async selectFeed(id: string, feeds: { id: string; name: string; rules?: Record<string, unknown> }[]) {
    const sameFeed = (this.feed.id || '') === id;
    if (this.mode === 'feed' && sameFeed) { this.paint(); return; }
    const discardDraft = !sameFeed && this.dirty;
    if (discardDraft && !await this.owner?.ask('switch')) return;
    if (this.mode !== 'feed' || !discardDraft) this.rememberView();
    if (discardDraft) this.views.forget(`feed:${this.feed.id || 'draft'}`);
    this.resetRequests(); this.clearView(); this.mode = 'feed'; this.collection = null;
    if (!sameFeed) { this.feed = draftOf(feeds.find(feed => feed.id === id) as never); this.dirty = false; }
    if (!id) this.draftCreated = true;
    const kept = this.restoreView(); this.paint(true);
    await this.task(async () => { await this.current(tellSelection(this.feed.id || null, this.requests.signal)); if (this.feed.id && !this.dirty && !kept) { await this.keptPage(); await this.loadPage(false, false); } });
  }
  async selectFeatured() {
    if (this.mode === 'featured') return;
    this.rememberView(); this.resetRequests(); this.clearView(); this.mode = 'featured'; this.collection = null;
    const kept = this.restoreView(); this.paint(true);
    if (kept) { this.watchFeaturedPage(); this.paint(); }
    if (!kept) await this.task(async () => { await this.keptPage(); await this.loadPage(false, false); });
  }
  async selectCollection(selected: CurateCollection | undefined) {
    if (!selected) return;
    if (this.mode === 'collection' && this.collection?.id === selected.id) { this.paint(); return; }
    this.rememberView(); this.resetRequests(); this.clearView(); this.mode = 'collection'; this.collection = selected;
    const kept = this.restoreView(); this.paint(true);
    if (!kept) await this.task(async () => { await this.keptPage(); await this.loadPage(false, true); });
  }
  /** "New feed": an empty feed to fill in the conditions window, opened at once (old K:826). */
  async newFeed(opened: () => void) {
    if (this.busy || !this.configured) return false;
    if (this.dirty && !await this.owner?.ask('discard')) return false;
    if (this.dirty) this.views.forget(`feed:${this.feed.id || 'draft'}`);
    this.views.forget('feed:draft');
    this.resetRequests();
    Object.assign(this, { mode: 'feed', draftCreated: true, collection: null, feed: blankFeed(), images: [], result: null, cursor: null, applied: null, dirty: false });
    opened(); this.paint(true);
    await this.task(() => this.current(tellSelection(null, this.requests.signal)));
    return true;
  }
  /** Saves the feed being edited, tells the server it is shown and asks its pictures (old K:829). */
  async save() {
    const previousId = this.feed.id, generation = this.epoch;
    this.feed = draftOf(await this.current(saveFeed(this.feed as unknown as CurateFeed)) as never);
    if (previousId !== this.feed.id) this.views.forget(`feed:${previousId || 'draft'}`);
    this.dirty = false; this.cursor = null;
    await this.current(tellSelection(this.feed.id!, this.requests.signal)); await this.loadPage();
    if (this.owner && generation === this.epoch) this.owner.toast(tr('feedSavedToast'), { kind: 'success' });
  }
  /** "Restore saved": the conditions as saved, asked again (old K:827). */
  async restore(saved: CurateFeed | undefined) { if (!saved) return; this.feed = draftOf(saved as never); this.dirty = false; this.cursor = null; await this.loadPage(); }
  /** Deletes the saved feed (after the question) and goes back to the featured pictures (old K:830). */
  async deleteFeed() {
    const id = this.feed.id!; await this.current(removeFeed(id)); this.views.forget(`feed:${id}`); this.clearView();
    Object.assign(this, { feed: blankFeed(), dirty: false, draftCreated: false, mode: 'featured' });
    if (!this.restoreView()) await this.loadPage();
  }
  /** Removes the collection's registration (after the question) and goes back to the featured pictures (old K:840). */
  async removeCollection() {
    const id = this.collection!.id; await this.current(removeCollection(id)); this.views.forget(`collection:${id}`); this.clearView();
    this.mode = 'featured'; this.collection = null;
    if (!this.restoreView()) await this.loadPage();
  }
  /** ☆/★ on a feed in the street (old K:831). */
  async favorite(feed: CurateFeed) { const updated = await this.current(setFeedFavorite(feed.id, !feed.favorite)); if (this.feed.id === feed.id) this.feed.favorite = updated.favorite; }
  /** A creator was added to a feed from "About this picture" (old K:12-21): its kept view goes; the open feed follows. */
  creatorSaved(feed: CurateFeed) {
    this.views.forget(`feed:${feed.id}`);
    const open = this.feed.id === feed.id && !this.dirty;
    if (open) { this.feed = draftOf(feed as never); if (this.mode === 'feed') this.cursor = null; }
    this.paint();
    if (open && this.mode === 'feed') void this.task(() => this.loadPage(false, false));
  }
  /** A condition changed in the window (old K:370): the page so far no longer has a next page. */
  markDirty() { this.dirty = true; this.cursor = null; this.paint(); }

  /** The screen opened (again): the first time the featured pictures (kept page, then asked); later what was shown (old K:652-704). */
  async open() {
    if (!this.configured) { this.paint(); return; }
    if (!this.loaded) { this.loaded = true; this.paint(); await this.task(async () => { await this.keptPage(); await this.loadPage(false, false); }); return; }
    this.paint(true);
    if (this.mode === 'featured' && !this.ratingsReload) { this.watchFeaturedPage(); this.paint(); }
    if (this.ratingsReload || this.mode === 'feed' && (this.queryInterrupted || this.result?.partial) && (!this.applied || JSON.stringify(this.feed.rules) === JSON.stringify(this.applied.rules))) await this.task(() => this.loadPage(false, false));
  }
  /** The saved feeds were read again (old K:675-694): a feed saved elsewhere drops its kept view; the open one follows. */
  feedsRead(items: { id: string; revision?: number; name: string }[], previous: { id: string; revision?: number }[]) {
    for (const feed of items) if (previous.find(item => item.id === feed.id)?.revision !== feed.revision) this.views.forget(`feed:${feed.id}`);
    const latest = items.find(item => item.id === this.feed.id);
    if (this.loaded && latest && latest.revision !== this.feed.revision && !this.dirty) {
      this.feed = draftOf(latest as never); this.cursor = null;
      if (this.mode === 'feed' && this.owner) { this.paint(); void this.task(() => this.loadPage(false, false)); }
    }
  }
  /** The content ratings were read (old K:705-720): changed ratings throw away the pictures (the conditions being edited stay). */
  ratingsRead(prefs: ContentRatings | null, reset: () => void) {
    const key = ratingsKey(prefs);
    if (!prefs || key === this.ratings) return false;
    const first = !this.ratings; this.ratings = key; this.configured = prefs.configured === true;
    if (!first) { this.resetRequests(); this.clearView(); this.views.clear(); reset(); this.ratingsReload = this.loaded || Boolean(this.owner); if (this.collection) this.collection = { ...this.collection, previewUrl: null }; }
    this.paint(true);
    if (!this.owner || !this.configured) return true;
    if (!this.loaded) void this.open();
    else void this.task(async () => { await this.loadPage(false, false); });
    return true;
  }
}

/** Curate's one state while the app stays open. */
export const feeds = new Feeds();
