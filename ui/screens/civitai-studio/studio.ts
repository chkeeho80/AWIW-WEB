// Civitai › Studio (#civitai/studio): pictures that turned out well are gathered here and put on Civitai as an unpublished
// draft; publishing is done there. The articles' first page is the article itself, resting beside the titles of the others
// (titles.ts, letter.ts). For pictures one page of them that move (stage.ts): the posts made so far and the recent pictures a
// new one is gathered from (home.ts), an open post and one of its pictures (post.ts), the look before sending (look.ts), and
// an article's writing page (letter.ts). What is written is kept by save.ts. The windows: finding models on Civitai
// (windows/finder.ts), all that is sent and a picture's own data (windows/details.ts).
import { LitElement, html, nothing } from 'lit';
import { addDraftAttachment, addDraftImages, askPublished, categoryList, createDraft, draftList, duplicateDraft, exportDraft, importDraft, notThereDraft, readDraft, recoverDraft, removeAttachment, removeDraft, reviewDraft, setDraftCover, submitDraft, templateList } from '../../data/civitai-studio.ts';
import type { Draft, DraftImage, DraftKind, DraftList, DraftReview, DraftRow } from '../../data/civitai-studio-types.ts';
import { forgetCovers, watchCovers } from './covers.ts';
import { contentRatings, visitDomain } from '../../data/civitai-settings.ts';
import { is4k } from '../../../shared/image-enlarge.js';
import { newestMedia, recentMedia, type RecentMedia } from '../../data/library-media.ts';
import { failureOf, isAbort, type Reading } from '../../data/live.ts';
import { base, motionReduced } from '../../parts/base.ts';
import { controls } from '../../parts/controls.ts';
import { sideMenuEdge } from '../../parts/side-menu.ts';
import { editorStyles } from './editor/editor-styles.ts';
import { caption, gathered, home, homeTop } from './home.ts';
import type { StudioContext } from './index.ts';
import { columns, Letter } from './letter.ts';
import { letterStyles } from './letter-styles.ts';
import { look, type Going } from './look.ts';
import { beside, SETTINGS, under, type PostActions } from './post.ts';
import { DraftWork } from './save.ts';
import { Stage, type Shot, type StagePost, type Where } from './stage.ts';
import { studioStyles } from './styles.ts';
import { tr } from './text.ts';
import { start, titles } from './titles.ts';
import { carried, clock, counts, hasGone, IMPORT_LIMIT, isPublic, mayBeThere, MODEL_LIMIT, POST_LIMIT, previewOf, ratio, remoteId, shownDrafts, standing, thumbUrl, unknownModels, untitled } from './view.ts';
import './windows/finder.ts';
import type { FinderHost, StudioFinder } from './windows/finder.ts';
import './windows/details.ts';

/** A file put in with an article may be this large. */
const ATTACHMENT_LIMIT = 30 * 1024 * 1024;
/** The post being gathered on the first page, before the server has made it. */
const NEW = 'new';
/** An article before its first letter: only the screen has it. */
const blank = (): Draft => ({ id: '', kind: 'article', title: '', detail: '', content: '', tags: [], rating: 'PG', category: null, coverId: '', modelVersionId: null, images: [], attachments: [], state: 'local', error: '', remote: null, revision: 0, updatedAt: '' } as unknown as Draft);
/** How often the server is asked how far a send has come. */
const ASK_EVERY = 700;

type Ask = { title: string; text?: string; yes: string; no?: string; danger?: boolean; pictures?: string[]; input?: string; answer(yes: boolean | string): void };

/** What another screen hands over: pictures from the library for a post. */
export type StudioPayload = { imageIds?: string[] };

/** Saves a reply as a file in the downloads. */
function download(value: unknown, name: string) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' })), link = document.createElement('a');
  link.href = url; link.download = name; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
/** A picture's shape, read from its small copy when nothing else says it. */
const shapeOf = (id: string) => new Promise<{ width: number; height: number }>(resolve => { const img = new Image(); img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight }); img.onerror = () => resolve({ width: 0, height: 0 }); img.src = thumbUrl(id); });

export class CivitaiStudio extends LitElement {
  static styles = [base, controls, studioStyles, letterStyles, editorStyles];
  static properties = { list: { state: true }, kind: { state: true }, query: { state: true }, busy: { state: true }, error: { state: true }, retrying: { state: true }, ask: { state: true }, tick: { state: true }, review: { state: true }, details: { state: true } };
  declare context: StudioContext;
  declare list: Reading<DraftList>;
  declare kind: DraftKind;
  declare query: string;
  /** A change that must finish before the next (new, open, import, duplicate, remove). */
  declare busy: boolean;
  /** The last action's failure, shown over the page. */
  declare error: string;
  /** "Read again" was pressed and the answer has not come. */
  declare retrying: boolean;
  declare ask: Ask | null;
  /** What goes to Civitai of the open draft, while it is looked over or sent. */
  declare review: DraftReview | null;
  /** The window of plain facts that is open. */
  declare details: 'sent' | 'raw' | null;
  /** Bumped when the open draft, its saving or the pictures at hand change (they live outside Lit's properties). */
  declare tick: number;
  /** The open draft and its saving (null draft: the first page). */
  readonly work = new DraftWork(() => { this.tick++; }, saved => this.moveRow(saved), () => this.busy);
  /** The open article stands on the first page, beside the titles, until it is pressed. */
  private resting = true;
  /** The title chosen there; its article may still be on its way. */
  private chosen = '';
  /** The empty sheet lies on the first page in the place of an article that is already sent: the titles stay beside it. */
  private arrived = false;
  /** An article that could not be read is not asked for again by itself. */
  private unread = '';
  /** The one picture looked at in an open post; empty for all of them. */
  private one = '';
  /** The recent pictures and videos, and where to read on (null: all read; undefined: nothing asked yet). */
  private recent: RecentMedia[] = [];
  private recentNext: number | null | undefined;
  private recentAsk: AbortController | null = null;
  private recentFailed = false;
  /** Pictures pressed for a new post or for the open one, in order. */
  private picks: RecentMedia[] = [];
  private adding = false;
  /** How far the sending has come; null when nothing is sent. */
  private going: Going | null = null;
  /** The post sent a moment ago. */
  private just = '';
  private size = { W: 1920, H: 1000, left: 118, scale: 1 };
  private readonly stage = new Stage({
    press: (what, post, id) => what === 'wall' ? this.pick(id) : what === 'post' ? post === NEW ? void this.gather() : void this.open(post) : this.show(this.one === id ? '' : id),
    order: ids => this.change(d => { d.images = ids.map(id => d.images.find(image => image.galleryId === id)!); }),
    more: () => { void this.readRecent(); },
  });
  constructor() {
    super();
    Object.assign(this, { list: draftList.get(), kind: 'images', query: '', busy: false, error: '', retrying: false, ask: null, tick: 0, review: null, details: null });
  }
  private unwatch: (() => void)[] = [];
  private sizeWatch: ResizeObserver | null = null;
  private ratingsSeen = '';
  /** Civitai was asked how the sent posts stand, since the screen was opened. */
  private askedThere = false;
  /** Back from Civitai: a draft may have been published there. */
  private backHere = () => { if (!document.hidden) void askPublished(); };
  /** Pictures handed over before the drafts were read. */
  private incoming: StudioPayload | null = null;
  /** Counts the opens; an answer for an older one is dropped (the screen moved on). */
  private generation = 0;
  /** A change was on its way when the screen was left. */
  private leftBusy = false;

  connectedCallback() {
    super.connectedCallback();
    this.unwatch = [draftList.subscribe(value => { this.list = value; this.retrying = false; if (value.data && !this.askedThere) { this.askedThere = true; void askPublished(); } }), visitDomain.subscribe(() => { this.tick++; }), watchCovers(() => { this.tick++; }),
      // The content ratings chosen in Settings decide which model pictures may be shown: an open search asks again.
      contentRatings.subscribe(({ data }) => {
        const seen = JSON.stringify(data), first = !this.ratingsSeen;
        if (!data || seen === this.ratingsSeen) return;
        this.ratingsSeen = seen;
        if (!first) { forgetCovers(); this.finder?.ratingsChanged(); }
      })];
    this.sizeWatch = new ResizeObserver(() => this.measure());
    this.sizeWatch.observe(this);
    document.addEventListener('keydown', this.key);
    if (this.work.draft?.id) void this.comeBack(this.work.draft); else if (this.work.draft) this.follow(this.work.draft);
    // What was made meanwhile stands first in the wall on the way back.
    this.stage.toNewest();
    this.unwatch.push(newestMedia.subscribe(this.newest));
    addEventListener('beforeunload', this.unload); addEventListener('pagehide', this.hide); addEventListener('online', this.online);
    addEventListener('focus', this.backHere); document.addEventListener('visibilitychange', this.backHere);
  }
  /** The page is laid out in units of its own: 1920 × 1000 of them at the size it is designed for, fewer on a smaller screen so words stay readable. */
  private measure() {
    const w = this.clientWidth, h = this.clientHeight;
    if (!w || !h) return;
    const scale = Math.max(.8, Math.min(w / 1920, h / 1000)), edge = sideMenuEdge(this);
    this.size = { W: w / scale, H: h / scale, left: (edge ? edge + 22 : 56) / scale, scale };
    this.tick++;
  }
  /**
   * Back on a draft left open: what was being saved lands first, then the server's version is read. It can be written on
   * meanwhile, and the read is taken only when nothing was; but when a change was on its way at leaving (a send, a cover),
   * the draft waits for the read, for what is written on the older revision could not be saved.
   */
  private async comeBack(left: Draft) {
    this.follow(left);
    const read = async () => {
      try { await this.work.flush(); return await readDraft(left.id); } catch (error) {
        if (failureOf(error).status !== 404) throw error;
        // Removed meanwhile: there is nothing to open, so the first page shows.
        if (this.work.draft?.id === left.id) { this.work.forget(left.id); this.dropRow(left.id); this.shut(); }
        return null;
      }
    };
    if (this.leftBusy) { this.leftBusy = false; await this.run(read); return; }
    const mine = this.generation, current = () => mine === this.generation && !this.busy && this.work.draft?.id === left.id;
    try {
      const next = await read();
      if (next && current() && !this.work.dirty && !this.work.saving && next.updatedAt !== this.work.draft!.updatedAt) this.adopt(next);
    } catch (error) { if (current()) this.failed(error); }
  }
  /** Closing the window with unsaved edits keeps a recovery copy and tries to save; asks to stay only when no copy could be kept.
   *  Hiding the page does the same; a connection that comes back saves what waits. */
  private unload = (event: BeforeUnloadEvent) => { if (!this.work.dirty) return; const kept = this.work.backup(); this.work.save().catch(() => {}); if (!kept) { event.preventDefault(); event.returnValue = ''; } };
  private hide = () => { this.work.backup(); this.work.save().catch(() => {}); };
  private online = () => { if (this.work.dirty && !this.work.conflicted) this.work.save().catch(() => {}); };
  disconnectedCallback() {
    super.disconnectedCallback();
    for (const stop of this.unwatch) stop();
    document.removeEventListener('keydown', this.key);
    removeEventListener('beforeunload', this.unload); removeEventListener('pagehide', this.hide); removeEventListener('online', this.online);
    removeEventListener('focus', this.backHere); document.removeEventListener('visibilitychange', this.backHere); this.askedThere = false;
    this.work.flush().catch(() => {});
    for (const stop of this.letterWatch) stop();
    this.letter.drop(); this.stage.leave(); this.recentAsk?.abort(); this.recentAsk = null;
    this.unwatch = []; this.letterWatch = []; this.sizeWatch?.disconnect(); this.sizeWatch = null; this.generation++;
    // Nothing on its way is waited for after leaving, and a question or a window over the page is not there on the way back.
    if (this.going) this.review = null;
    this.leftBusy = this.busy;
    this.going = null; this.busy = false; this.details = null; this.adding = false; if (this.work.draft) this.picks = []; this.ask?.answer(false);
  }
  private get finder() { return this.renderRoot.querySelector<StudioFinder>('awiw-studio-finder'); }
  private get at(): Where { const d = this.work.draft; return !d ? 'home' : this.review ? 'look' : d.kind === 'article' ? !d.id && !this.work.dirty && !this.work.saving ? 'blank' : this.resting && d.id ? 'rest' : 'write' : this.one && d.images.length > 1 ? 'one' : 'open'; }

  /* ---- what stands on the page ---- */
  private shot(image: { galleryId: string; width?: number; height?: number; mediaType?: unknown; duration?: unknown; name?: string }, label: string, more: Partial<Shot> = {}): Shot {
    return { id: image.galleryId, ratio: ratio(image), label, video: image.mediaType === 'video' ? clock(image.duration) : '', ...more };
  }
  private rowOf(row: DraftRow): StagePost {
    const images = row.preview?.images || [], at = standing(row), name = untitled(row.title), just = this.just === row.id && remoteId(row) && !isPublic(row.there) ? visitDomain.get() : null;
    // A post without pictures stands as an empty place.
    const shots = images.length ? images.map((image, i) => this.shot(image, i ? `${name} ${i + 1}` : `${name} · ${counts(images)}`, { dim: at === 'stopped' && !image.sent })) : [{ id: 'words', ratio: .8, label: name, words: tr('emptyPlace') }];
    return { id: row.id, shots, sent: at === 'sent', caption: caption(row, { open: () => { void this.open(row.id); } }, just), room: just !== null ? 230 : at === 'local' || at === 'sent' ? 190 : 270 };
  }
  private openPost(d: Draft, fresh: RecentMedia[]): StagePost {
    const at = standing(d), bare = (image: DraftImage) => !carried(image).length && !unknownModels(image).length;
    const shots = d.images.map((image, i) => this.shot(image, `${tr('nthPicture', { n: i + 1 })} · ${image.name}`, {
      dim: at === 'stopped' && !hasGone(image) || !!this.going && !hasGone(image),
      note: [i || d.images.length < 2 ? '' : tr('cover'), image.hideMeta ? tr('promptOff') : ''].filter(Boolean).join(' · '), warn: at === 'local' ? bare(image) ? tr('noModel') : unknownModels(image).length ? tr('checkModel') : '' : '' }));
    return { id: d.id, shots: [...shots, ...fresh.map(item => this.shot({ ...item, galleryId: item.id }, item.name || ''))], sent: at === 'sent', caption: html``, room: 0 };
  }
  private rows() { return shownDrafts(this.list.data?.items || [], this.kind, this.query); }
  protected updated() {
    if (this.incoming && this.list.data && !this.busy) { const payload = this.incoming; this.incoming = null; void this.take(payload); }
    const d = this.work.draft, at = this.at, fresh = this.picks, home_ = at === 'home', posts = this.kind === 'images' ? this.rows().map(row => this.rowOf(row)) : [], just = posts.findIndex(post => post.id === this.just);
    if (just > 0) { const first = posts.findIndex(post => post.sent); posts.splice(Math.max(0, first), 0, ...posts.splice(just, 1)); }
    if (home_ && this.kind === 'images' && fresh.length) posts.unshift({ id: NEW, sent: false, shots: fresh.map(item => this.shot({ ...item, galleryId: item.id }, item.name || '')), caption: gathered(fresh, this.busy, () => { void this.gather(); }), room: 280 });
    const inside = new Set(d?.images.map(image => image.galleryId)), wall = d?.kind === 'images' ? this.recent.filter(item => !inside.has(item.id)) : this.recent;
    const local = !!d && standing(d) === 'local', sent = posts.filter(post => post.sent).length;
    this.stage.show({ at, ...this.size, article: d ? d.kind === 'article' : this.kind === 'article', posts, wall: wall.map(item => this.shot({ ...item, galleryId: item.id }, item.name || tr('picture'), { large: is4k(item) })),
      open: d && (d.kind === 'images' || at === 'look') ? d.kind === 'images' ? this.openPost(d, this.adding ? fresh : []) : this.cover(d) : null, one: this.one,
      picks: new Map(fresh.map((item, i) => [item.id, i + 1])), adding: this.adding, movable: local && !this.work.locked() && !this.adding, pressable: (d?.images.length || 0) > 1 && !this.review,
      words: [html`${tr('writtenHere')}`, html`${tr('onCivitai')}<i>${sent}</i>`], wallShown: true });
    const light = at === 'one' ? this.one : d ? d.kind === 'article' ? d.coverId : d.images[0]?.galleryId : fresh[0]?.id || posts[0]?.shots.find(shot => shot.words === undefined)?.id || (this.kind === 'images' ? wall[0]?.id : '');
    this.stage.light(light || '');
    this.letter.sync(); this.toChosen();
    if (this.kind === 'article' && !d && !this.busy && !this.chosen && this.list.data && !this.incoming) this.firstArticle();
    // The question is a modal <dialog>: the page behind is still while it asks.
    for (const modal of this.renderRoot.querySelectorAll<HTMLDialogElement>('dialog.sd-ask-veil')) if (!modal.open) modal.showModal();
    if (this.ask && !this.shadowRoot?.activeElement?.closest('.sd-ask')) this.renderRoot.querySelector<HTMLElement>('.sd-ask-input, .sd-ask-no')?.focus();
  }
  /** An article before sending stands as its cover, or as its name when it has none. */
  private cover(d: Draft): StagePost {
    const cover = d.images.find(image => image.galleryId === d.coverId);
    return { id: d.id, shots: [cover ? { id: cover.galleryId, ratio: 1.5, label: untitled(d.title) } : { id: 'words', ratio: 1.5, label: untitled(d.title), words: untitled(d.title) }], sent: false, caption: html``, room: 0 };
  }

  /** What was made since goes in front, unless the wall is moved along: what is being looked at stays under the hand. */
  private newest = ({ data, error }: ReturnType<typeof newestMedia.get>) => {
    const had = new Set(this.recent.map(item => item.id)), made = data?.items.filter(item => !had.has(item.id)) || [], failed = !!error && !had.size;
    if (data && this.recentNext === undefined) this.recentNext = data.next;
    else if (failed === this.recentFailed && (!made.length || !this.stage.atNewest)) return;
    this.recent = [...made, ...this.recent]; this.recentFailed = failed; this.tick++;
  };
  /** The next of the recent pictures and videos. */
  private async readRecent() {
    if (this.recentAsk || this.recentNext == null) return;
    const ask = this.recentAsk = new AbortController();
    try {
      const page = await recentMedia(this.recentNext, ask.signal), had = new Set(this.recent.map(item => item.id));
      if (ask !== this.recentAsk) return;
      this.recent = [...this.recent, ...page.items.filter(item => !had.has(item.id))]; this.recentNext = page.next;
      this.recentFailed = false;
    } catch (error) { if (!isAbort(error)) this.recentFailed = true; } finally { if (ask === this.recentAsk) { this.recentAsk = null; this.tick++; } }
  }

  /** The list's row for a saved draft follows it without reading the list again. */
  private moveRow(saved: Draft) {
    const list = draftList.get().data;
    if (!list) return;
    const row = { title: saved.title, tags: saved.tags, state: saved.state, error: saved.error, remote: saved.remote, revision: saved.revision, updatedAt: saved.updatedAt, imageCount: saved.images.length, preview: previewOf(saved) };
    draftList.set({ data: { ...list, items: list.items.some(one => one.id === saved.id) ? list.items.map(one => one.id === saved.id ? { ...one, ...row } : one) : [{ id: saved.id, kind: saved.kind, ...row }, ...list.items] }, error: null });
  }
  private dropRow(id: string) { const list = draftList.get().data; if (list) draftList.set({ data: { ...list, items: list.items.filter(row => row.id !== id) }, error: null }); draftList.nudge(); }
  private failed(error: unknown) { if (!isAbort(error)) this.error = failureOf(error).message || tr('requestFailed'); }
  private async run(work: () => Promise<Draft | null | void>) {
    if (this.busy) return;
    const mine = ++this.generation;
    this.busy = true; this.error = '';
    try {
      const next = await work();
      if (mine === this.generation && next) this.adopt(next);
    } catch (error) { if (mine === this.generation) this.failed(error); } finally { if (mine === this.generation) { this.busy = false; this.work.resume(); } }
  }
  private adopt(next: Draft) {
    if (this.work.draft?.id !== next.id) { this.one = ''; this.adding = false; this.picks = []; }
    this.work.adopt(next); this.kind = next.kind; this.chosen = next.kind === 'article' ? next.id : ''; this.just = ''; this.moveRow(this.work.draft!); this.tick++;
    this.follow(next);
  }
  /** An article reads the templates and the kept categories for as long as it is open; Civitai is asked only when none are kept. */
  private follow(next: Draft) {
    if (next.kind !== 'article') return;
    if (!this.letterWatch.length) this.letterWatch = [templateList.subscribe(() => { this.tick++; }), categoryList.subscribe(() => { this.tick++; this.letter.categories(); })];
    this.letter.categories();
  }
  private shut() { this.work.close(); this.one = ''; this.review = null; this.adding = false; this.picks = []; this.chosen = ''; this.resting = true; this.tick++; }

  /* ---- the first page ---- */
  private open = (id: string) => this.run(() => readDraft(id));
  private turn = (kind: DraftKind) => {
    if (kind === this.kind || this.busy) return;
    void this.landed(() => { this.shut(); this.kind = kind; this.query = ''; this.unread = ''; this.stage.toStart(); });
  };
  /** Leaves the article on the page once what was written on it is saved. */
  private async landed(leave: () => void) {
    try { await this.work.flush(); } catch (error) { this.failed(error); return; }
    this.generation++; leave();
  }
  /** The articles' first page opens with the latest one while it is still being written, or with an empty sheet once that one is sent (or there is none). */
  private firstArticle() {
    const rows = shownDrafts(this.list.data!.items, 'article', ''), first = rows.find(row => row.id === this.just) || rows[0];
    if (!first || first.id !== this.just && standing(first) === 'sent') this.freshSheet(!!first); else if (rows[0].id !== this.unread) void this.choose(first.id);
  }
  /** Lays another article on the page. Only the last one asked for comes, and writing on meanwhile stays with the one there. */
  private choose = async (id: string) => {
    if (this.busy || id === this.chosen && this.work.draft?.id === id) return;
    const rows = this.rows(), at = (one: string) => rows.findIndex(row => row.id === one), from = this.chosen, mine = ++this.generation;
    this.chosen = id; this.error = ''; this.tick++;
    try {
      await this.work.flush();
      const next = await readDraft(id);
      if (mine !== this.generation) { if (this.chosen === id && this.work.draft?.id !== id) { this.chosen = this.work.draft?.id || ''; this.tick++; } return; }
      this.letter.way = from && at(from) >= 0 ? Math.sign(at(id) - at(from)) : 0;
      if (this.work.draft) this.letter.leave();
      const just = this.just;
      this.resting = true; this.unread = ''; this.adopt(next); this.just = just; this.work.resume();
    } catch (error) { if (mine === this.generation) { this.unread = id; this.chosen = this.work.draft?.id || ''; this.failed(error); this.tick++; } }
  };
  private step = (by: number) => { const rows = this.rows(), next = rows[rows.findIndex(row => row.id === this.chosen) + by]; if (next) void this.choose(next.id); };
  /** From resting to writing, where it was pressed or (from its button) after the last word. */
  private wake = () => { if (!this.resting || this.work.draft?.kind !== 'article') return; this.generation++; this.chosen = this.work.draft.id; this.resting = false; this.tick++; };
  private writeOn = () => { if (this.chosen !== this.work.draft?.id) return; this.wake(); void this.updateComplete.then(() => this.letter.writeOn()); };
  private freshSheet(arrived = false) {
    this.arrived = arrived;
    this.letter.way = 0; this.chosen = ''; this.resting = false; this.work.adopt(blank()); this.follow(this.work.draft!); this.tick++;
    void this.updateComplete.then(() => this.renderRoot.querySelector<HTMLElement>('.sd-arttitle')?.focus({ preventScroll: true }));
  }
  private fresh = () => { if (!this.busy) void this.landed(() => this.freshSheet()); };
  /** The chosen title stands at the middle of its list while there are more than fit. */
  private shownTitle = '';
  private toChosen() {
    const list = this.renderRoot.querySelector<HTMLElement>('.sd-titles'), row = list?.querySelector<HTMLElement>('.is-on'), key = this.chosen + '|' + this.query + '|' + (this.work.draft?.id === this.chosen);
    if (!list || !row) { this.shownTitle = ''; return; }
    if (key === this.shownTitle) return;
    const first = !this.shownTitle; this.shownTitle = key;
    // Its details open under it meanwhile: the place is right once they are open.
    const go = (smooth: boolean) => list.scrollTo({ top: row.offsetTop - list.clientHeight * .36, behavior: smooth && !motionReduced() ? 'smooth' : 'auto' });
    go(!first); if (!motionReduced()) setTimeout(() => { if (key === this.shownTitle && row.isConnected) go(true); }, 460);
  }
  private pick(id: string) {
    if (this.busy) return;
    const had = this.picks.findIndex(item => item.id === id), item = this.recent.find(one => one.id === id);
    if (had >= 0) { this.picks = this.picks.filter(one => one.id !== id); this.tick++; return; }
    if (!item) return;
    if (this.picks.length + (this.adding ? this.work.draft?.images.length || 0 : 0) >= POST_LIMIT) { this.context.toast(tr('postLimit'), { kind: 'error' }); return; }
    if (!this.work.draft && !this.picks.length) this.stage.toStart();
    this.picks = [...this.picks, item]; this.tick++;
  }
  /** The pressed pictures become a post. */
  private async gather() {
    const ids = this.picks.map(item => item.id);
    if (!ids.length) return;
    await this.run(async () => { const made = await createDraft({ kind: 'images', imageIds: ids }); this.stage.rename(NEW, made.id); return made; });
  }
  private chooseImport = () => this.renderRoot.querySelector<HTMLInputElement>('input[type=file].sd-import')?.click();
  private async imported(event: Event) {
    const input = event.target as HTMLInputElement, file = input.files?.[0];
    input.value = '';
    if (!file) return;
    if (file.size > IMPORT_LIMIT) { this.error = tr('importTooLarge'); return; }
    await this.run(async () => {
      let post: unknown; try { post = JSON.parse(await file.text()); } catch { throw new Error(tr('notPostFile')); }
      const made = await importDraft(post); await this.work.flush(); this.resting = true; this.letter.way = 0; return made; });
  }
  private retry = () => { if (this.retrying) return; this.retrying = true; draftList.nudge(); };
  /** One step back: from the look to the post, from one picture to all, from adding to the post, and from there to the first page. */
  private back = () => { if (this.review) this.closeReview(); else if (this.adding) { this.adding = false; this.picks = []; this.tick++; } else if (this.at === 'one') this.show(''); else void this.toHome(); };
  /** To the first page: what is waiting is saved first, and the list is read again. */
  private async toHome() {
    const d = this.work.draft;
    if (this.busy || !d) return;
    try { await this.work.flush(); } catch (error) { this.failed(error); return; }
    this.kind = d.kind;
    // An article stays where it lies, and the titles come back beside it.
    if (d.kind === 'article' && this.work.draft?.id) { this.chosen = this.work.draft.id; this.resting = true; this.error = ''; this.tick++; } else this.shut();
    draftList.nudge();
  }

  /* ---- the open draft ---- */
  /** A question; one with an input (a template's name) answers with the words written. */
  private question = (ask: Omit<Ask, 'answer'>) => new Promise<boolean | string>(resolve => { this.ask = { ...ask, answer: yes => { this.ask = null; resolve(yes); } }; });
  /** The article beside the open draft: its kept editor, chosen template, categories and link window. */
  private readonly letter = new Letter({
    work: this.work, mode: () => { const at = this.at; return at === 'rest' || at === 'blank' ? at : 'write'; }, wake: this.wake, root: () => this.shadowRoot, redraw: () => { this.tick++; }, change: apply => this.change(apply), pick: purpose => this.pickForLetter(purpose),
    clearCover: () => { void this.letterChange(d => setDraftCover(d.id, d.revision, '')); }, attach: file => this.attach(file), removeAttachment: id => { void this.letterChange(() => removeAttachment(id)); }, question: this.question,
  });
  private letterWatch: (() => void)[] = [];
  /** A change that goes through the server (pictures, a cover, files): what is waiting is saved first. */
  private async letterChange(send: (d: Draft) => Promise<Draft>) {
    const sheet = this.work.sheet;
    if (!this.work.draft || this.work.locked() || this.busy) return false;
    try {
      await this.work.made();
      if (!this.work.draft || this.work.sheet !== sheet) return false;
      this.busy = true;
      this.work.adopt(await send(this.work.draft)); this.moveRow(this.work.draft!);
      return true;
    } catch (error) { this.failed(error); return false; } finally { this.busy = false; this.tick++; }
  }
  /** A file put in with an article, up to 30 MiB, sent as base64. */
  private attach(file: File) {
    if (file.size > ATTACHMENT_LIMIT) { this.error = tr('attachmentTooBig'); return; }
    void this.letterChange(async d => {
      const base64 = await new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result).split(',')[1]); reader.onerror = () => reject(new Error(tr('fileUnreadable'))); reader.readAsDataURL(file); });
      return addDraftAttachment(d.id, this.work.draft!.revision, { name: file.name, base64 });
    });
  }
  /** The cover or a picture for the body from the app's asset chooser. */
  private pickForLetter(purpose: 'cover' | 'body') {
    if (!this.work.draft || this.work.locked() || this.busy) return;
    const words: Record<string, string> = purpose === 'cover' ? { assetsTitle: tr('coverTitle'), useThis: tr('coverUse'), assetsDescription: tr('coverNote2') } : { useThis: tr('bodyUse'), assetsDescription: tr('bodyNote') };
    this.context.chooseAsset({ mediaType: 'image', words: key => words[key], use: async chosen => {
      const id = chosen.assetId, sheet = this.work.sheet;
      if (!id || !this.work.draft || this.work.locked() || this.busy) return false;
      await this.letterChange(d => purpose === 'cover' ? setDraftCover(d.id, d.revision, id) : d.images.some(image => image.galleryId === id) ? Promise.resolve(d) : addDraftImages(d.id, d.revision, [id]));
      if (!this.work.draft || this.work.sheet !== sheet) return null;
      if (purpose === 'body') { const editor = this.letter.editor; editor?.setImages(this.work.draft.images); editor?.insertImage(id, this.work.draft.images.find(image => image.galleryId === id)?.name || ''); }
      return true;
    } }).catch(error => this.failed(error));
  }
  /** A picture or video of the library through the app's asset chooser: it is picked, as if pressed in the wall. */
  private fromLibrary = (video: boolean) => {
    const words: Record<string, string> = video
      ? { assetsTitle: tr('videoTitle'), search: tr('videoSearch'), loading: tr('videoLoading'), choosing: tr('videoChoosing'), empty: tr('videoEmpty'), noMatches: tr('videoNoMatches'),
        pageEmpty: tr('videoPageEmpty'), loadFailed: tr('videoLoadFailed'), choose: tr('addToPost'), useThis: tr('addToPost'), assetsDescription: tr('addVideoNote') }
      : { useThis: tr('addToPost'), assetsDescription: tr('addPictureNote') };
    this.context.chooseAsset({ mediaType: video ? 'video' : 'image', words: key => words[key], use: async chosen => {
      const id = chosen.assetId;
      if (!id || this.busy) return false;
      if (this.picks.some(item => item.id === id) || this.adding && this.work.draft?.images.some(image => image.galleryId === id)) return true;
      if (!this.recent.some(item => item.id === id)) this.recent = [{ id, mediaType: video ? 'video' : 'image', ...await shapeOf(id) }, ...this.recent];
      this.pick(id);
      return true;
    } }).catch(error => this.failed(error));
  };
  private startAdding() { if (this.work.locked()) return; this.adding = true; this.one = ''; this.picks = []; this.stage.toNewest(); this.tick++; newestMedia.nudge(); }
  /** The pressed pictures go into the open post, all at once. */
  private async addPicked() {
    const ids = this.picks.map(item => item.id);
    if (ids.length && !await this.letterChange(d => addDraftImages(d.id, d.revision, ids))) return;
    this.adding = false; this.picks = []; this.tick++;
  }

  private change(apply: (d: Draft) => void) { const d = this.work.draft; if (!d || this.work.locked()) return; apply(d); this.work.markDirty(); }
  /** One picture of the open post on its own, or all of them ('' ); data typed as JSON is taken in first. */
  private show(id: string) {
    try { this.work.captureMeta(); } catch (error) { this.failed(error); return; }
    this.one = id; this.tick++;
    void this.updateComplete.then(() => { const side = this.renderRoot.querySelector('.sd-side'); if (side) side.scrollTop = 0; });
  }
  private get image(): DraftImage | null { const images = this.work.draft?.images || []; return images.find(image => image.galleryId === this.one) || (images.length === 1 ? images[0] : null); }
  private edit(apply: (image: DraftImage, d: Draft) => void) { this.change(d => { const image = this.image; if (image) apply(image, d); }); }
  /** One of a picture's settings: numbers stay numbers, an empty field takes the setting away; the data shown as JSON follows. */
  private setting(key: string, value: string) {
    if (!SETTINGS.some(([name]) => name === key)) return;
    try { this.work.captureMeta(); } catch (error) { this.failed(error); return; }
    this.edit((image, d) => {
      const text = value.trim(), number = Number(text), meta = image.meta ||= {};
      if (text === '') delete meta[key];
      else meta[key] = ['steps', 'cfgScale', 'seed'].includes(key) && Number.isFinite(number) && (key !== 'seed' || Number.isSafeInteger(number)) ? number : text;
      this.work.metadata.set(d.id + ':' + image.galleryId, JSON.stringify(meta, null, 2));
    });
  }
  private finderHost: FinderHost = {
    images: () => this.work.draft?.images || [],
    put: (version, into) => {
      const d = this.work.draft, id = Number(version.id), has = (image: DraftImage) => image.resources.find(row => Number(row.versionId) === id);
      if (!d || this.work.locked()) return false;
      const mine = d.images.filter(image => into.includes(image.galleryId)), full = mine.filter(image => !has(image) && image.resources.length >= MODEL_LIMIT);
      if (full.length === mine.length) { this.context.toast(tr('modelsFull'), { kind: 'error' }); return false; }
      this.change(() => { for (const image of mine) { const row = has(image); if (row) row.included = true; else if (!full.includes(image)) image.resources.push({ versionId: id, type: version.type || '', weight: null, included: true, name: version.modelName || '', versionName: version.name || '' }); } });
      if (full.length) this.context.toast(tr('someFull', { n: full.length }), { kind: 'error' });
      return true;
    },
    takeOut: (id, from) => this.change(d => { for (const image of d.images) if (from.includes(image.galleryId)) image.resources = image.resources.filter(row => Number(row.versionId) !== id); }),
    close: () => { this.tick++; },
  };
  private find(ids: string[]) {
    const d = this.work.draft;
    if (!d || this.work.locked()) return;
    try { this.work.captureMeta(); } catch (error) { this.failed(error); return; }
    const n = ids.length, bare = d.images.filter(image => ids.includes(image.galleryId) && !carried(image).length).map(image => image.galleryId);
    this.finder?.start(n < 2 ? [{ name: tr('intoThis'), ids }] : [{ name: tr('allOf', { n }), ids }, ...bare.length && bare.length < n ? [{ name: tr('bareOf', { n: bare.length }), ids: bare }] : []]);
  }

  private readonly post: PostActions = {
    field: (name, value) => this.change(d => { if (name === 'modelVersionId') d.modelVersionId = value ? Number(value) : null; else d[name] = value; }),
    addTags: text => this.change(d => {
      const max = d.kind === 'article' ? 100 : 5;
      for (const tag of text.split(',').map(word => word.trim()).filter(Boolean)) if (d.tags.length < max && !d.tags.some(old => old.toLowerCase() === tag.toLowerCase())) d.tags.push(tag);
    }),
    removeTag: index => this.change(d => { d.tags.splice(index, 1); }),
    save: () => { this.work.save().catch(() => {}); },
    recoveryCopy: () => { const d = this.work.draft; if (d) download({ format: 'awiw-web-studio-recovery-v1', draft: d, metadata: Object.fromEntries(this.work.metadata) }, (d.title || 'studio-draft') + '-recovery.json'); },
    useSaved: async () => {
      const d = this.work.draft;
      if (!d || !await this.question({ title: tr('askUseSaved'), text: tr('useSavedText'), yes: tr('useSaved') })) return;
      await this.run(async () => { const latest = await readDraft(d.id); this.work.forget(d.id); return latest; });
    },
    duplicate: async () => {
      const d = this.work.draft;
      if (!d || this.busy) return;
      const twice = mayBeThere(d);
      if (twice && !await this.question({ title: tr(remoteId(d) ? 'askTwiceThere' : 'askTwice'), text: tr('twiceText'), yes: tr('duplicateAnyway') })) return;
      try { if (this.work.dirty && !this.work.locked()) await this.work.save(); } catch (error) { this.failed(error); return; }
      await this.run(() => duplicateDraft(d.id, twice));
    },
    exportFile: async () => {
      const d = this.work.draft;
      if (!d) return;
      try { if (this.work.dirty && !this.work.locked()) await this.work.save(); download(await exportDraft(d.id), (d.title || 'studio-draft') + '.json'); } catch (error) { this.failed(error); }
    },
    remove: async () => {
      const d = this.work.draft;
      if (!d) return;
      const pictures = (d.kind === 'article' ? d.images.filter(image => image.galleryId === d.coverId) : d.images).map(image => image.galleryId);
      if (!await this.question({ title: tr('askRemove', { name: untitled(d.title) }), text: tr(remoteId(d) ? 'removeKeepsBoth' : 'removeKeeps'), yes: tr('removeHere'), danger: true, pictures: pictures.slice(0, 5) })) return;
      // What is waiting is not saved; only a save already on its way is let finish.
      await this.run(async () => { await this.work.settle(); const id = this.work.draft?.id || d.id; if (id) { await removeDraft(id); this.work.forget(id); } this.dropRow(id); this.shut(); });
    },
    add: () => this.startAdding(), one: id => this.show(id), look: () => { void this.lookOver(); },
    // The answer of a send never came: the number of the draft made there tells whether it arrived.
    recover: id => { void this.run(() => recoverDraft(this.work.draft!.id, id)); },
    notThere: async () => {
      const d = this.work.draft;
      if (d && await this.question({ title: tr('askNotThere'), text: tr('notThereText'), yes: tr('notThereYes') })) await this.run(() => notThereDraft(d.id));
    },
    find: ids => this.find(ids), dropModel: id => this.finderHost.takeOut(id, this.finderHost.images().map(image => image.galleryId)),
    hideAll: hide => this.change(d => { for (const image of d.images) image.hideMeta = hide; }),
    model: (index, key, value) => this.edit(image => { const row = image.resources[index]; if (!row) return; if (key === 'included') row.included = !!value; else row.weight = value === '' || !Number.isFinite(Number(value)) ? null : Number(value); }),
    removeModel: index => this.edit(image => { image.resources.splice(index, 1); }),
    sameModels: async () => {
      if (!this.image || !await this.question({ title: tr('askApply'), text: tr('applyText'), yes: tr('applyYes') })) return;
      this.edit((source, d) => { for (const other of d.images) if (other !== source) other.resources = JSON.parse(JSON.stringify(source.resources)); });
    },
    hide: () => this.edit(image => { image.hideMeta = !image.hideMeta; }),
    sending: (key, on) => this.change(d => { d[key] = on; }),
    text: (name, value) => this.edit(image => { image[name] = value; }), setting: (key, value) => this.setting(key, value),
    raw: () => { this.details = 'raw'; },
    move: to => { const id = this.image?.galleryId; this.change(d => { const from = d.images.findIndex(image => image.galleryId === id); if (from < 0 || to < 0 || to >= d.images.length) return; d.images.splice(to, 0, ...d.images.splice(from, 1)); }); },
    library: () => { const image = this.image; if (image) this.context.openGallery(image.galleryId, image.mediaType === 'video' ? 'video' : 'image'); },
    takeOut: () => {
      const image = this.image, d = this.work.draft;
      if (!image || !d) return;
      const next = d.images[d.images.indexOf(image) + 1] || d.images[d.images.indexOf(image) - 1];
      this.change(draft => { draft.images = draft.images.filter(one => one !== image); if (draft.coverId === image.galleryId) draft.coverId = ''; });
      this.one = d.images.length > 1 && this.one ? next?.galleryId || '' : ''; this.tick++;
    },
  };

  /* ---- sending ---- */
  /** Looks the open draft over: what is waiting is saved, and the server says exactly what would go, with a new nonce for it. Nothing leaves the PC. */
  private async lookOver() {
    const d = this.work.draft;
    if (!d || this.busy || this.review) return;
    const mine = ++this.generation;
    this.busy = true; this.error = '';
    try {
      this.work.captureMeta();
      // The save must not see the screen as busy with itself.
      if (this.work.dirty) { this.busy = false; await this.work.save(); this.busy = true; }
      const review = await reviewDraft(d.id);
      if (mine === this.generation && this.work.draft?.id === d.id) { this.one = ''; this.adding = false; this.picks = []; this.review = review; }
    } catch (error) { if (mine === this.generation) this.failed(error); } finally { if (mine === this.generation) this.busy = false; }
  }
  private closeReview = () => { if (this.going || !this.review) return; this.details = null; this.review = null; };
  /**
   * Sends the looked-over revision. The answer comes only when all is done, so the draft is read meanwhile to see which files
   * Civitai has: they light up one by one. When the draft reads back as sent, the first page shows with it in front; a send that
   * fails or stops halfway stays on the draft with its message.
   */
  private send = async () => {
    const review = this.review, d = this.work.draft;
    if (!review || !d || this.going) return;
    const mine = this.generation, of = d.kind === 'article' ? review.images.length + review.attachments.length : d.images.length;
    let failed: unknown = null, result: Draft | null = null, latest: Draft | null = null, done = false;
    this.busy = true; this.details = null; this.going = { at: d.images.filter(hasGone).length, of, making: false }; this.tick++;
    const look_ = (now: Draft) => {
      if (done || mine !== this.generation || this.work.draft?.id !== now.id) return;
      this.work.draft.images = now.images; this.going = { at: now.images.filter(hasGone).length, of, making: now.state === 'creating' }; this.tick++;
    };
    const watch = async () => { while (!done && mine === this.generation) { await new Promise(resolve => setTimeout(resolve, ASK_EVERY)); if (!done) await readDraft(d.id).then(look_, () => {}); } };
    void watch();
    try { result = await submitDraft(d.id, review.nonce, review.revision); } catch (error) { failed = error; }
    done = true;
    if (mine !== this.generation) return;
    try { latest = await readDraft(d.id); } catch { latest = result; }
    if (mine !== this.generation) return;
    this.going = null; this.busy = false; this.review = null;
    if (latest && this.work.draft?.id === d.id) this.work.adopt(latest);
    if (!failed && latest?.state === 'submitted') {
      this.moveRow(latest); this.kind = d.kind; if (d.kind === 'article') this.resting = true; else this.shut();
      this.just = d.id; this.stage.toStart();
      this.context.toast(tr('sentToast'));
    } else if (failed && !latest?.error) this.failed(failed);
    draftList.nudge(); this.tick++;
  };

  /**
   * Pictures handed over from the library: an open image post that can still change is asked whether they go into it or into a
   * new one; otherwise a new post is made with them. Handed over before the drafts are read, they wait for the list.
   */
  async take(payload: StudioPayload) {
    if (!payload?.imageIds?.length) return;
    if (!this.list.data || this.busy) { this.incoming = payload; this.requestUpdate(); return; }
    const imageIds = payload.imageIds, d = this.work.draft;
    try { if (this.work.dirty) await this.work.save(); } catch (error) { this.failed(error); return; }
    this.kind = 'images';
    if (d?.kind === 'images' && !this.work.locked() && !this.review && await this.question({ title: tr('askAddOpen'), yes: tr('addToOpen'), no: tr('makeNewPost'), pictures: imageIds.slice(0, 5) })) { await this.letterChange(open => addDraftImages(open.id, open.revision, imageIds)); return; }
    await this.run(() => createDraft({ kind: 'images', imageIds }));
  }

  /** Esc goes one step back (a field being typed in only lets go); ←/→ move the picture the keyboard is on, or go to the next one looked at. */
  private key = (event: KeyboardEvent) => {
    const d = this.work.draft;
    if (!this.isConnected || event.defaultPrevented || this.details || this.finder?.open || document.querySelector('dialog[open]') || this.renderRoot.querySelector('dialog[open]')) return;
    const inside = event.composedPath()[0] as HTMLElement, typing = inside?.matches?.('input:not([type=checkbox]),textarea,select,[contenteditable],[contenteditable] *'), by = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0;
    if (event.key === 'Escape') {
      if (typing) { if (d && !inside.closest('.letter-body')) { event.preventDefault(); inside.blur(); } return; }
      if (this.going) return;
      if (d && this.at !== 'rest' && !(this.at === 'blank' && (this.arrived || !this.list.data?.items.some(row => row.kind === 'article')))) { event.preventDefault(); this.back(); } else if (this.picks.length) { event.preventDefault(); this.picks = []; this.tick++; }
      return;
    }
    if (this.at === 'rest' && !typing) {
      const to = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0;
      if (to) { event.preventDefault(); this.step(to); } else if (event.key === 'Enter' && !inside?.closest?.('button, a')) { event.preventDefault(); this.writeOn(); }
      return;
    }
    if (!by || typing || !d || d.kind !== 'images' || this.review || this.adding) return;
    if (this.at === 'one') { const next = d.images[d.images.indexOf(this.image!) + by]; if (next) { event.preventDefault(); this.show(next.galleryId); } return; }
    const id = this.stage.focused(this.shadowRoot?.activeElement), from = d.images.findIndex(image => image.galleryId === id), to = from + by;
    if (from < 0 || standing(d) !== 'local' || this.work.locked()) return;
    event.preventDefault();
    if (to >= 0 && to < d.images.length) { this.change(draft => { draft.images.splice(to, 0, ...draft.images.splice(from, 1)); }); void this.updateComplete.then(() => this.stage.focus(id)); }
  };

  /* ---- drawing ---- */
  private notice() {
    const failure = this.list.error;
    if (!this.error && !failure) return nothing;
    return html`<div class="sd-notice" role="alert">${this.error ? html`<p>${this.error} <button type="button" class="sd-word" @click=${() => { this.error = ''; }}>${tr('close')}</button></p>` : nothing}
      ${failure ? html`<p>${tr('listFailed')} ${failure.message} <button type="button" class="sd-word is-lit" ?disabled=${this.retrying} @click=${this.retry}>${tr('readAgain')}</button></p>` : nothing}</div>`;
  }
  private askCard() {
    const a = this.ask;
    if (!a) return nothing;
    return html`<dialog class="sd-ask-veil" aria-label=${a.title} @close=${() => a.answer(false)}><form class="sd-ask" @submit=${(event: Event) => {
      event.preventDefault(); const words = this.renderRoot.querySelector<HTMLInputElement>('.sd-ask-input')?.value.trim(); if (a.input === undefined) a.answer(true); else if (words) a.answer(words); }}>
      ${a.pictures?.length ? html`<div class="sd-ask-pictures">${a.pictures.map(id => html`<img src=${thumbUrl(id)} alt="">`)}</div>` : nothing}<h2>${a.title}</h2>${a.text ? html`<p>${a.text}</p>` : nothing}
      ${a.input !== undefined ? html`<input class="sd-field sd-ask-input" maxlength="80" aria-label=${a.title} placeholder=${a.input}>` : nothing}
      <div><button class="sd-go is-small ${a.danger ? 'is-danger' : ''} sd-ask-yes">${a.yes}</button><button type="button" class="sd-word sd-ask-no" @click=${() => a.answer(false)}>${a.no || tr('cancel')}</button></div></form></dialog>`;
  }

  render() {
    const d = this.work.draft, at = this.at, { W, H, left, scale } = this.size, locked = this.work.locked(), room = Stage.room(W, left), rows = this.rows(), waiting = !this.list.data && !this.list.error || this.retrying && !this.list.data;
    const raw = this.details === 'raw' && d && this.image ? { name: this.image.name, locked, text: this.work.metadata.get(d.id + ':' + this.image.galleryId) ?? JSON.stringify(this.image.meta || {}, null, 2),
      write: (text: string) => { const image = this.image; if (image && !this.work.locked()) { this.work.metadata.set(d.id + ':' + image.galleryId, text); this.work.markDirty(); } } } : null;
    const view = { work: this.work, busy: this.busy, domain: visitDomain.get(), image: this.image, at: at === 'one' ? 'one' as const : 'open' as const, there: d ? (this.list.data?.items || []).find(row => row.id === d.id)?.there : undefined }, high = H - 98 - (this.adding ? 330 : 40);
    const items = this.list.data?.items || [], articles = items.some(row => row.kind === 'article'), sheet = at === 'rest' || at === 'blank' || at === 'write', front = at === 'rest' || at === 'blank' && this.arrived, bareHome = at === 'home' || front || at === 'blank' && !articles;
    const top = { kind: this.kind, rows: items, query: this.query, busy: this.busy }, turns = { kind: this.turn, query: (words: string) => { this.query = words; this.stage.toStart(); }, importFile: this.chooseImport };
    // On the page of one picture the row of small ones is as far as the pictures go; on the open post the words under them follow the last row.
    return html`<div class="sd" data-at=${at} data-locked=${locked} style="width:${W}px;height:${H}px;zoom:${scale};--left:${left}px;--at:${columns(W).left}px;--meta:${columns(W).meta}px" @wheel=${(event: WheelEvent) => this.stage.wheel(event)}>
        ${this.stage.glow}<div class="sd-shade"></div>
        ${at === 'blank' ? html`<i class="sd-lamp"></i>` : nothing}
        ${sheet ? this.letter.view(this.busy, { ...this.post, look: () => { void this.lookOver(); } }, W, H) : nothing}
        ${bareHome && this.kind === 'article' ? html`${homeTop(top, turns)}${waiting ? html`<p class="sd-wait" role="status">${tr('readingPosts')}</p>` : nothing}` : nothing}
        ${this.kind === 'article' && articles && (at === 'home' || front || at === 'write') ? titles({ rows, chosen: this.chosen, draft: d, just: this.just, busy: this.busy, domain: visitDomain.get(), away: at === 'write', query: this.query }, { fresh: this.fresh, choose: this.choose, write: this.writeOn, look: () => { void this.lookOver(); }, step: this.step }) : nothing}
        ${at === 'blank' && !front ? start(!articles, templateList.get().data?.items || [], { show: template => { this.letter.shown = template; this.tick++; }, use: template => this.letter.useTemplate(template) }) : nothing}
        ${at === 'home' && this.kind === 'images' ? home({ ...top, loading: waiting, shown: rows.length + (this.picks.length ? 1 : 0), bare: !this.recent.length && this.recentNext !== undefined || this.recentFailed && !this.recent.length, wallTop: Stage.wall(H, rows.length + this.picks.length > 0) },
          { ...turns, library: this.fromLibrary, makePictures: () => this.context.makePictures() }) : nothing}
        ${bareHome ? nothing : html`<button type="button" class="sd-word sd-back" ?disabled=${!!this.going} @click=${this.back}>← ${at === 'one' ? tr('allPictures') : at === 'look' ? tr('toPost') : tr(d!.kind === 'article' ? 'articles' : 'imagePosts')}</button>`}
        ${this.adding ? html`<div class="sd-tray"><h2>${tr('trayTitle')}</h2><span>${(d?.images.length || 0) + this.picks.length} / ${POST_LIMIT}</span><button type="button" class="sd-word" @click=${() => this.fromLibrary(false)}>${tr('fromLibrary')}</button><button type="button" class="sd-word" @click=${() => this.fromLibrary(true)}>${tr('videoFromLibrary')}</button>
          <button type="button" class="sd-go is-small" ?disabled=${this.busy} @click=${() => this.addPicked()}>${this.picks.length ? tr('putPicked', { n: this.picks.length }) : tr('doneFinding')}</button></div>` : nothing}
        ${this.stage.el}
        ${d && (at === 'open' || at === 'one') ? html`<div class="sd-side" style="left:${room.at}px;width:${room.side}px;height:${high}px"><div>${beside(view, this.post)}</div></div>
          ${at === 'open' ? html`<div class="sd-under" style="top:${this.adding ? H - 430 : H - 66}px">${d.images.length || standing(d) !== 'local' ? this.adding ? nothing : under(d, locked, this.post) : html`<button type="button" class="sd-go is-small" ?disabled=${locked} @click=${() => this.startAdding()}>${tr('choosePictures')}</button>`}</div>` : nothing}` : nothing}
        ${d && this.review ? html`<div class="sd-look">${look(d, this.review, this.busy, this.going, { back: this.closeReview, send: this.send, all: () => { this.details = 'sent'; } })}</div>` : nothing}
        ${this.notice()}
      </div>
      ${this.askCard()}${at === 'write' ? this.letter.linkWindow() : nothing}
      <awiw-studio-finder .host=${this.finderHost}></awiw-studio-finder>
      <awiw-studio-details .sent=${this.details === 'sent' && this.review && d ? { review: this.review, draft: d } : null} .raw=${raw} .close=${() => { this.details = null; }}></awiw-studio-details>
      <input type="file" class="sd-import" accept="application/json,.json" hidden @change=${this.imported}>`;
  }
}
customElements.define('awiw-civitai-studio', CivitaiStudio);
