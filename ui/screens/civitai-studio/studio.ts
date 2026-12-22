// Civitai › Studio (#civitai/studio): a desk where what goes to Civitai is made ready on this PC. An image post is a bundle
// of postcards, an article is a letter; sending closes the envelope and stamps it. Rebuilt from the old screen
// (src/civitai-studio.js + src/civitai-studio-view.js, main 7a6b356c): the desk (desk.ts), the bundle of postcards
// (postcards.ts), the letter (letter.ts), its saving (save.ts), and looking it over and sending it (send.ts).
import { LitElement, html, nothing } from 'lit';
import { addDraftAttachment, addDraftImages, categoryList, createDraft, draftList, duplicateDraft, exportDraft, importDraft, readDraft, recoverDraft, removeAttachment, removeDraft, resourcePreviews, reviewDraft, setDraftCover, submitDraft, templateList } from '../../data/civitai-studio.ts';
import type { Draft, DraftImage, DraftKind, DraftList, DraftReview } from '../../data/civitai-studio-types.ts';
import { contentRatings, visitDomain } from '../../data/civitai-settings.ts';
import { failureOf, isAbort, type Reading } from '../../data/live.ts';
import { getLocale } from '../../../shared/i18n.js';
import { base, motionReduced } from '../../parts/base.ts';
import { sideMenuEdge } from '../../parts/side-menu.ts';
import { editorStyles } from './editor/editor-styles.ts';
import { back, PARAMETERS } from './back.ts';
import { desk } from './desk.ts';
import type { StudioContext } from './index.ts';
import { Letter } from './letter.ts';
import { fitTable, post, removeQuestion, tools } from './postcards.ts';
import { DraftWork } from './save.ts';
import { flyIn, reviewView, SEND_TIMES, sendStyles, type SendPhase } from './send.ts';
import { letterStyles } from './letter-styles.ts';
import { studioStyles } from './styles.ts';
import { tr } from './text.ts';
import './windows/stamps.ts';
import type { StudioStampsWindow } from './windows/stamps.ts';
import './windows/review.ts';
import { IMPORT_LIMIT, thumbUrl } from './view.ts';

/** A file put in with a letter may be this large (old T:262). */
const ATTACHMENT_LIMIT = 30 * 1024 * 1024;

type Ask = { title: string; text?: string; yes: string; no?: string; danger?: boolean; cards?: DraftImage[]; facts?: [string, string][]; input?: string; answer(yes: boolean | string): void };
type Scoped = HTMLElement & { startViewTransition?: (update: () => Promise<void> | void) => { finished: Promise<void>; ready: Promise<void> } };

/** What another screen hands over: pictures from the library for a post (old T:180 processIncoming, A:122 studio.open). */
export type StudioPayload = { imageIds?: string[] };
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/** Saves a reply as a file in the downloads (old T:179). */
function download(value: unknown, name: string) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' })), link = document.createElement('a');
  link.href = url; link.download = name; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export class CivitaiStudio extends LitElement {
  static styles = [base, studioStyles, letterStyles, editorStyles, sendStyles];
  static properties = { list: { state: true }, kind: { state: true }, query: { state: true }, busy: { state: true }, error: { state: true }, retrying: { state: true }, ask: { state: true }, tick: { state: true }, review: { state: true }, detail: { state: true } };
  declare context: StudioContext;
  declare list: Reading<DraftList>;
  declare kind: DraftKind;
  declare query: string;
  /** A change that must finish before the next (new, open, import, duplicate, remove). */
  declare busy: boolean;
  /** The last action's failure, shown over the screen. */
  declare error: string;
  /** "Read the drafts again" was pressed and the answer has not come. */
  declare retrying: boolean;
  /** The question on screen (remove, use the saved version). */
  declare ask: Ask | null;
  /** What goes into the envelope of the open draft, while it is looked over or sent (old state.review / state.sending.review). */
  declare review: DraftReview | null;
  /** "See everything that is sent" is open (old state.reviewDetail). */
  declare detail: boolean;
  /** Bumped when the open draft or its saving changes (they live in `work`, outside Lit's properties). */
  declare tick: number;
  /** The open draft and its saving (null draft: the desk). */
  readonly work = new DraftWork(() => { this.tick++; }, saved => this.moveRow(saved), () => this.busy);
  /** Pictures that failed to load, by address; they show "Original image unavailable" instead. */
  private readonly unavailable = new Set<string>();
  private dragged = '';
  /** The postcard turned over (its back is shown) and which one it is; the first when none was chosen (old activeImage). */
  private imageOpen = false;
  private selected = '';
  /** Stamp pictures by model version (null: it has none), and the versions being asked for (old resourcePreviews, previewPending). */
  private readonly previews = new Map<number, string | null>();
  private readonly previewPending = new Set<number>();
  private previewGeneration = 0;
  /** The draft being opened or closed: its envelope on the desk is the one that moves. */
  private pendingId = '';
  constructor() {
    super();
    Object.assign(this, { list: draftList.get(), kind: 'images', query: '', busy: false, error: '', retrying: false, ask: null, tick: 0, review: null, detail: false });
  }
  private unwatch: (() => void)[] = [];
  private sizeWatch: ResizeObserver | null = null;
  private told = false;
  private ratingsSeen = '';
  /** The picture shown full size over the page (its gallery id; old state.imagePreview). */
  private preview = '';
  /** The stamp window is open for the turned postcard (old state.resourcePicker). */
  private stampsOpen = false;
  /** The envelope is being closed and sent (the review stays on screen until it is done; old state.sending). */
  private sending = false;
  /** Pictures handed over before the drafts were read (old state.pending). */
  private incoming: StudioPayload | null = null;
  /** Counts the opens; an answer for an older one is dropped (the screen moved on). */
  private generation = 0;
  /** A change was on its way when the screen was left. */
  private leftBusy = false;

  connectedCallback() {
    super.connectedCallback();
    this.unwatch = [draftList.subscribe(value => { this.list = value; this.retrying = false; }),
      // The content ratings chosen in Settings decide which stamp pictures may be shown: they are asked for again (old T:312).
      contentRatings.subscribe(({ data }) => {
        const seen = JSON.stringify(data), first = !this.ratingsSeen;
        if (!data || seen === this.ratingsSeen) return;
        this.ratingsSeen = seen;
        if (first) return;
        this.previewGeneration++; this.previews.clear(); this.previewPending.clear(); this.tick++;
        this.renderRoot.querySelector<StudioStampsWindow>('awiw-studio-stamps')?.ratingsChanged();
      })];
    // The words at the left edge stand clear of the floating side menu: its dock's right edge and 22 (src/sidebar-island.css:233-234).
    this.sizeWatch = new ResizeObserver(() => {
      const edge = sideMenuEdge(this); this.style.setProperty('--sd-clear', edge ? edge + 22 + 'px' : '');
      fitTable(this.renderRoot.querySelector('.sd-table'));
    });
    this.sizeWatch.observe(this);
    document.addEventListener('keydown', this.key);
    if (this.work.draft) void this.comeBack(this.work.draft);
    addEventListener('beforeunload', this.unload); addEventListener('pagehide', this.hide); addEventListener('online', this.online);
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
        // Removed meanwhile: there is nothing to open, so the desk shows.
        if (this.work.draft?.id === left.id) { this.work.forget(left.id); this.work.close(); this.imageOpen = false; this.selected = ''; this.tick++; draftList.nudge(); }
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
   *  Hiding the page does the same; a connection that comes back saves what waits (old T:309). */
  private unload = (event: BeforeUnloadEvent) => { if (!this.work.dirty) return; const kept = this.work.backup(); this.work.save().catch(() => {}); if (!kept) { event.preventDefault(); event.returnValue = ''; } };
  private hide = () => { this.work.backup(); this.work.save().catch(() => {}); };
  private online = () => { if (this.work.dirty && !this.work.conflicted) this.work.save().catch(() => {}); };
  disconnectedCallback() {
    super.disconnectedCallback();
    for (const stop of this.unwatch) stop();
    document.removeEventListener('keydown', this.key);
    removeEventListener('beforeunload', this.unload); removeEventListener('pagehide', this.hide); removeEventListener('online', this.online);
    this.work.flush().catch(() => {});
    for (const stop of this.letterWatch) stop();
    this.letter.drop();
    this.unwatch = []; this.letterWatch = []; this.sizeWatch?.disconnect(); this.sizeWatch = null; this.generation++;
    // Nothing on its way is waited for after leaving, and a question or a window over the page is not there on the way back.
    if (this.sending) this.review = null;
    this.leftBusy = this.busy;
    this.sending = false; this.busy = false; this.told = false; this.stampsOpen = false; this.preview = ''; this.ask?.answer(false);
  }
  protected updated() {
    if (!this.told && (this.list.data || this.list.error)) { this.told = true; this.context?.ready(); }
    if (this.incoming && this.list.data && !this.busy) { const payload = this.incoming; this.incoming = null; void this.take(payload); }
    fitTable(this.renderRoot.querySelector('.sd-table'));
    this.hydratePreviews();
    this.letter.sync();
    // The question is a modal <dialog> in the page's top layer, so its veil covers the side menu as every app window does
    // (awiw-dialog, measured in the shell 2026-12-20) and the old sheet did; the page behind is inert while it asks.
    for (const modal of this.renderRoot.querySelectorAll<HTMLDialogElement>('dialog.sd-ask-veil, dialog.sd-preview')) if (!modal.open) modal.showModal();
    if (this.ask && !this.shadowRoot?.activeElement?.closest('.sd-ask')) this.renderRoot.querySelector<HTMLElement>('.sd-ask-input, .sd-ask-no')?.focus();
  }

  private activeImage() { const d = this.work.draft; return d?.images.find(image => image.galleryId === this.selected) || d?.images[0]; }
  /** The pictures of the open postcard's stamps not asked for yet, in one request (old hydrateResourcePreviews). */
  private hydratePreviews() {
    if (this.work.draft?.kind !== 'images') return;
    const ids = [...new Set((this.activeImage()?.resources || []).map(r => Number(r.versionId)).filter(id => id > 0 && !this.previews.has(id) && !this.previewPending.has(id)))];
    if (!ids.length) return;
    const generation = this.previewGeneration;
    ids.forEach(id => this.previewPending.add(id));
    resourcePreviews(ids).then(result => {
      if (generation !== this.previewGeneration) return;
      for (const id of ids) this.previews.set(id, null);
      for (const item of (result as { items?: { id: unknown; thumbnailUrl?: string }[] }).items || []) this.previews.set(Number(item.id), item.thumbnailUrl || null);
      this.tick++;
    }).catch(() => {}).finally(() => ids.forEach(id => this.previewPending.delete(id)));
  }

  /** The desk's row for a saved draft follows it without reading the list again (old T:152). */
  private moveRow(saved: Draft) {
    const list = draftList.get().data;
    if (!list) return;
    const items = list.items.map(row => row.id === saved.id ? { ...row, title: saved.title, tags: saved.tags, state: saved.state, revision: saved.revision, updatedAt: saved.updatedAt, imageCount: saved.images.length } : row);
    draftList.set({ data: { ...list, items }, error: null });
  }

  /**
   * Turns the screen between the desk and a draft as one continuous change (old T:113-133): the envelope travels between
   * its place on the desk and its place beside the postcards, turning over when its side changes (flap on the desk, address
   * beside the postcards), and the peeking postcards travel to their places on the table. Where the browser cannot move a
   * part of the page on its own (element.startViewTransition), or with reduced motion, the screen just changes (old the same).
   */
  private async turn(update: () => void, flip: string[] = [], turnOver?: boolean) {
    const sd = this.renderRoot.querySelector<Scoped>('.sd');
    if (!sd?.startViewTransition || motionReduced() || document.hidden) { update(); this.tick++; await this.updateComplete; return; }
    // Between the desk and a bundle the envelope turns over when its side changes; between a bundle and a postcard's back the
    // postcard that changes face turns over (old T:118-128 state.vt.flip), and the stamps drop on when a back opens (sd-thunk).
    // Looking a draft over turns its envelope from the address side to the open flap and back (old T:119 side 'flap' for review).
    const row = draftList.get().data?.items.find(item => item.id === this.pendingId), turning = turnOver ?? (!flip.length && row?.state !== 'submitted');
    const parts = () => {
      const d = this.work.draft, open = !!d, back = open && this.imageOpen, lot = this.renderRoot.querySelector(`.sd-lot[data-id="${this.pendingId}"]`), looking = !!this.review;
      const envelope = back ? null : this.renderRoot.querySelector<HTMLElement>(looking ? '.sd-rvenv' : open ? '.sd-side .sd-env, .sd-right .sd-env' : `.sd-lot[data-id="${this.pendingId}"] .sd-env`);
      const cards: [HTMLElement, number, string][] = open
        ? [...this.renderRoot.querySelectorAll<HTMLElement>(looking ? '.sd-rvrow .sd-card[data-id]' : back ? '.sd-backcard[data-id], .sd-film .sd-card[data-id]' : '.sd-table .sd-card[data-id]')].map(card => [card, d!.images.findIndex(image => image.galleryId === card.dataset.id), card.dataset.id!])
        : [...lot?.querySelectorAll<HTMLElement>('.sd-pk') || []].map((card, index) => [card, index, '']);
      // A letter's paper travels too: folded in its envelope on the desk, open on the page, folded over the open envelope (old vt('sd-sheet')).
      const sheet = back ? null : this.renderRoot.querySelector<HTMLElement>(looking ? '.sd-rvrow .sd-mini' : open ? '.sd-sheet' : `.sd-lot[data-id="${this.pendingId}"] .sd-mini`);
      return { envelope, cards, sheet };
    };
    const name = (on: boolean) => {
      const { envelope, cards, sheet } = parts();
      if (sheet) sheet.style.viewTransitionName = on ? 'sd-sheet' : '';
      // The envelope keeps its name when a postcard turns over: going to a back it fades out on its own over the move (.75 s),
      // as the old screen's always-named envelope did, instead of vanishing with the page (.4 s).
      if (envelope) envelope.style.viewTransitionName = on ? 'sd-env' : '';
      for (const [card, index, id] of cards) { const turned = flip.indexOf(id); card.style.viewTransitionName = !on ? '' : turned >= 0 ? 'sd-f' + turned : 'sd-c' + index; }
    };
    name(true); sd.toggleAttribute('data-turn', turning); sd.toggleAttribute('data-flip', flip.length > 0);
    let changed!: () => void;
    const done = new Promise<void>(resolve => { changed = resolve; });
    const go = sd.startViewTransition(async () => { name(false); update(); this.tick++; await this.updateComplete; if (flip.length && this.imageOpen) sd.toggleAttribute('data-thunk', true); changed(); name(true); });
    // The screen is usable as soon as it has changed; the names are taken off when the move ends (the stamps' mark .35 s later).
    go.ready.catch(() => {});
    go.finished.catch(() => {}).then(() => { name(false); sd.removeAttribute('data-turn'); sd.removeAttribute('data-flip'); setTimeout(() => sd.removeAttribute('data-thunk'), 350); });
    await done;
  }

  private failed(error: unknown) { if (!isAbort(error)) this.error = failureOf(error).message || tr('requestFailed'); }
  private async run(work: () => Promise<Draft | null | void>, opening = false) {
    if (this.busy) return;
    const mine = ++this.generation;
    this.busy = true; this.error = '';
    try {
      const next = await work();
      if (mine === this.generation && next) await (opening ? this.turn(() => this.adopt(next)) : Promise.resolve(this.adopt(next)));
    } catch (error) { if (mine === this.generation) this.failed(error); } finally { if (mine === this.generation) { this.busy = false; this.work.resume(); } }
  }
  private adopt(next: Draft) {
    if (this.work.draft?.id !== next.id) { this.imageOpen = false; this.selected = ''; this.preview = ''; }
    this.work.adopt(next); this.kind = next.kind; this.tick++;
    this.follow(next);
  }
  /** What an open draft shows beside itself is read for as long as it is open. */
  private follow(next: Draft) {
    // A letter reads the templates and the kept categories when the first letter opens; Civitai is asked only when none are kept (old loadCategories).
    if (next.kind === 'article' && !this.letterWatch.length) this.letterWatch = [templateList.subscribe(() => { this.tick++; }), categoryList.subscribe(() => { this.tick++; this.letter.categories(); })];
    if (next.kind === 'article') this.letter.categories();
    // The Civitai address of a sent post opens on the site chosen in Settings; it is read only when such a post is open.
    if ((next.remote as { id?: unknown } | null)?.id && !this.unwatch.includes(this.domainWatch)) this.unwatch.push(this.domainWatch = visitDomain.subscribe(() => { this.tick++; }));
  }
  private domainWatch: () => void = () => {};
  private open = (id: string) => { this.pendingId = id; return this.run(() => readDraft(id), true); };
  private create = () => this.run(async () => { const made = await createDraft({ kind: this.kind }); this.pendingId = made.id; return made; }, true);
  private chooseImport = () => this.renderRoot.querySelector<HTMLInputElement>('input[type=file]')?.click();
  private async imported(event: Event) {
    const input = event.target as HTMLInputElement, file = input.files?.[0];
    input.value = '';
    if (!file) return;
    if (file.size > IMPORT_LIMIT) { this.error = tr('importTooLarge'); return; }
    await this.run(async () => { const made = await importDraft(JSON.parse(await file.text())); this.pendingId = made.id; return made; }, true);
  }
  private retry = () => { if (this.retrying) return; this.retrying = true; draftList.nudge(); };

  /** Back to the desk: what is waiting is saved first, and the desk reads its list again (old T:184). */
  private toDesk = async () => {
    const d = this.work.draft;
    if (this.busy || !d) return;
    try { await this.work.flush(); } catch (error) { this.failed(error); return; }
    this.pendingId = d.id; this.kind = d.kind;
    await this.turn(() => { this.work.close(); this.imageOpen = false; this.selected = ''; });
    draftList.nudge();
  };
  /** A question; one with an input (a template's name) answers with the words written (old ask with input). */
  private question(ask: Omit<Ask, 'answer'>) { return new Promise<boolean>(resolve => { this.ask = { ...ask, answer: yes => { this.ask = null; resolve(yes as boolean); } }; }); }
  private letterHost = {
    work: this.work, root: () => this.shadowRoot, redraw: () => { this.tick++; }, busy: () => this.busy,
    change: (apply: (d: Draft) => void) => this.change(apply), pick: (purpose: 'cover' | 'body') => this.pickForLetter(purpose),
    clearCover: () => this.letterChange(d => setDraftCover(d.id, d.revision, '')),
    attach: (file: File) => this.attach(file),
    removeAttachment: (id: string) => this.letterChange(() => removeAttachment(id)),
    question: (ask: { title: string; text?: string; yes: string; input?: string }) => new Promise<string | boolean>(resolve => { this.ask = { ...ask, answer: yes => { this.ask = null; resolve(yes); } }; }),
  };
  /** The letter beside the open draft: its kept editor, chosen template, categories and link window. */
  private readonly letter = new Letter(this.letterHost);
  private letterWatch: (() => void)[] = [];
  /** A change to the letter that goes through the server (cover, files): what is waiting is saved first (old T:209,235). */
  private async letterChange(send: (d: Draft) => Promise<Draft>) {
    const id = this.work.draft?.id;
    if (!id || this.work.locked() || this.busy) return;
    try {
      await this.work.save();
      if (this.work.draft?.id !== id) return;
      this.busy = true;
      this.work.adopt(await send(this.work.draft)); this.moveRow(this.work.draft!);
    } catch (error) { this.failed(error); } finally { this.busy = false; this.tick++; }
  }
  /** A file put in with the letter, up to 30 MiB, sent as base64 (old fileToBase64 and attachments, T:262-274). */
  private attach(file: File) {
    if (file.size > ATTACHMENT_LIMIT) { this.error = tr('attachmentTooBig'); return; }
    void this.letterChange(async d => {
      const base64 = await new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result).split(',')[1]); reader.onerror = () => reject(new Error(tr('fileUnreadable'))); reader.readAsDataURL(file); });
      return addDraftAttachment(d.id, this.work.draft!.revision, { name: file.name, base64 });
    });
  }
  /** The cover or a picture for the body from the app's asset chooser (old pick-cover, pick-body and chooseFromLibrary). */
  private pickForLetter(purpose: 'cover' | 'body') {
    if (!this.work.draft || this.work.locked() || this.busy) return;
    const words: Record<string, string> = purpose === 'cover' ? { assetsTitle: tr('coverTitle'), useThis: tr('coverUse'), assetsDescription: tr('coverNote2') } : { useThis: tr('bodyUse'), assetsDescription: tr('bodyNote') };
    this.context.chooseAsset({ mediaType: 'image', words: key => words[key], use: async chosen => {
      const id = chosen.assetId, draftId = this.work.draft?.id;
      if (!id || !draftId || this.work.locked() || this.busy) return false;
      await this.letterChange(d => purpose === 'cover' ? setDraftCover(d.id, d.revision, id) : d.images.some(image => image.galleryId === id) ? Promise.resolve(d) : addDraftImages(d.id, d.revision, [id]));
      if (this.work.draft?.id !== draftId) return null;
      if (purpose === 'body') { const editor = this.letter.editor; editor?.setImages(this.work.draft.images); editor?.insertImage(id, this.work.draft.images.find(image => image.galleryId === id)?.name || ''); }
      return true;
    } }).catch(error => this.failed(error));
  }

  private pick(video: boolean) {
    const d = this.work.draft;
    if (!d || this.work.locked() || this.busy) return;
    const words: Record<string, string> = video
      ? { assetsTitle: tr('videoTitle'), search: tr('videoSearch'), loading: tr('videoLoading'), choosing: tr('videoChoosing'), empty: tr('videoEmpty'), noMatches: tr('videoNoMatches'),
        pageEmpty: tr('videoPageEmpty'), loadFailed: tr('videoLoadFailed'), choose: tr('addToPost'), useThis: tr('addToPost'), assetsDescription: tr('addVideoNote') }
      : { useThis: tr('addToPost'), assetsDescription: tr('addPictureNote') };
    this.context.chooseAsset({ mediaType: video ? 'video' : 'image', words: key => words[key], use: chosen => this.addPicture(chosen.assetId) }).catch(error => this.failed(error));
  }
  /** One chosen picture or video into the post: what is waiting is saved first; a post holds 20 (old T:290-306). */
  private async addPicture(id?: string): Promise<boolean | null> {
    const draftId = this.work.draft?.id;
    if (!id || !draftId || this.work.locked() || this.busy) return false;
    try {
      await this.work.save();
      const d = this.work.draft;
      if (d?.id !== draftId) return null;
      this.busy = true;
      if (!d.images.some(image => image.galleryId === id)) {
        if (d.images.length >= 20) { this.context.toast(tr('postLimit'), { kind: 'error' }); return null; }
        this.work.adopt(await addDraftImages(draftId, d.revision, [id]));
        this.moveRow(this.work.draft!);
      }
    } catch (error) { if (!isAbort(error)) this.context.toast(failureOf(error).message, { kind: 'error' }); return null; } finally { this.busy = false; this.tick++; }
    return true;
  }

  /** Looks the open draft over: what is waiting is saved, the server says exactly what would go (and a new nonce for it), and
   *  the envelope turns to its open flap with the postcards over it (old review action, T:236). Nothing leaves the PC. */
  private lookOver = async () => {
    const d = this.work.draft;
    if (!d || this.busy || this.review) return;
    const mine = ++this.generation;
    this.busy = true; this.error = '';
    try {
      if (this.work.dirty && !this.work.locked()) await this.work.save();
      const review = await reviewDraft(d.id);
      if (mine !== this.generation || this.work.draft?.id !== d.id) return;
      this.pendingId = d.id;
      await this.turn(() => { this.imageOpen = false; this.review = review; }, [], true);
    } catch (error) { if (mine === this.generation) this.failed(error); } finally { if (mine === this.generation) this.busy = false; }
  };
  /** "Not yet": back to the draft, the envelope turning to its address side again (old close-review). */
  private closeReview = () => {
    if (this.sending || !this.review) return;
    this.detail = false;
    void this.turn(() => { this.review = null; }, [], true);
  };
  /** Marks the step of sending on the screen without drawing it again, as the old screen did (old phase(), T:240). */
  private phase(name: SendPhase) { this.renderRoot.querySelector<HTMLElement>('.sd')?.setAttribute('data-send', name); }
  /**
   * Closes the envelope and sends the looked-over revision (old submit, T:237-259): the postcards drop in, the flap closes while
   * Civitai is asked, and when the draft reads back as sent the envelope turns over and is stamped; then the desk. A send that
   * fails or stops halfway stays on the draft with its message (the recovery field shows for an unknown answer).
   */
  private send = async () => {
    const review = this.review, d = this.work.draft;
    if (!review || !d || this.sending) return;
    const sentId = d.id, sentKind = d.kind, mine = this.generation;
    let failed: unknown = null, result: Draft | null = null, latest: Draft | null = null, ok = false;
    this.sending = true; this.busy = true; this.detail = false; this.phase('');
    try {
      const count = flyIn(this.renderRoot); this.phase('in');
      const sent = submitDraft(sentId, review.nonce, review.revision).then(value => { result = value; }, error => { failed = error; });
      await wait(count * SEND_TIMES.card + SEND_TIMES.drop); this.phase('seal');
      await Promise.all([sent, wait(SEND_TIMES.seal)]);
      if (mine !== this.generation) return;
      try { latest = await readDraft(sentId); draftList.nudge(); } catch { latest = result; }
      ok = !failed && latest?.state === 'submitted';
      if (ok && mine === this.generation) { this.phase('turn'); await wait(SEND_TIMES.turn); this.phase('mark'); await wait(SEND_TIMES.mark); }
    } finally { this.sending = false; this.busy = false; }
    if (mine !== this.generation) return;
    this.renderRoot.querySelector('.sd')?.removeAttribute('data-send');
    if (latest && this.work.draft?.id === sentId) this.work.adopt(latest);
    if (ok) {
      this.context.toast(tr('sentToast'));
      this.pendingId = sentId; this.kind = sentKind;
      await this.turn(() => { this.review = null; this.work.close(); this.imageOpen = false; this.selected = ''; }, [], false);
      draftList.nudge();
      return;
    }
    this.review = null;
    if (failed && !isAbort(failed)) this.failed(failed);
  };
  /** Resumes a send that stopped without knowing Civitai's answer, with the number of the draft already made there (old recover, T:260). */
  private recover = (remoteId: number) => this.run(async () => { const d = this.work.draft!; return recoverDraft(d.id, remoteId); });

  /**
   * Pictures handed over from the library (old processIncoming, T:180): an open image post that can still change is asked
   * whether they go into it or into a new post; otherwise a new post is made with them. Handed over before the drafts are
   * read, they wait for the list (old state.pending).
   */
  async take(payload: StudioPayload) {
    if (!payload?.imageIds?.length) return;
    if (!this.list.data || this.busy) { this.incoming = payload; this.requestUpdate(); return; }
    const imageIds = payload.imageIds, d = this.work.draft;
    try { if (this.work.dirty) await this.work.save(); } catch (error) { this.failed(error); return; }
    this.kind = 'images';
    if (d?.kind === 'images' && !this.work.locked() && !this.review && await this.question({ title: tr('askAddOpen'), yes: tr('addToOpen'), no: tr('makeNewPost') })) {
      await this.run(async () => { if (this.work.dirty) await this.work.save(); const open = this.work.draft!; const next = await addDraftImages(open.id, open.revision, imageIds); this.moveRow(next); return next; });
      return;
    }
    await this.run(async () => { const made = await createDraft({ kind: 'images', imageIds }); this.pendingId = made.id; return made; }, true);
  }

  private change(apply: (d: Draft) => void) { const d = this.work.draft; if (!d || this.work.locked()) return; apply(d); this.work.markDirty(); }
  private move(id: string, by: number) {
    this.change(d => { const at = d.images.findIndex(image => image.galleryId === id), to = at + by; if (at < 0 || to < 0 || to >= d.images.length) return; [d.images[at], d.images[to]] = [d.images[to], d.images[at]]; });
  }
  private drop(id: string) {
    const from = this.dragged; this.dragged = '';
    if (!from || from === id) return;
    this.change(d => { const at = d.images.findIndex(image => image.galleryId === from), to = d.images.findIndex(image => image.galleryId === id); if (at < 0 || to < 0) return; const [moved] = d.images.splice(at, 1); d.images.splice(to, 0, moved); });
  }
  /** Esc on a bundle goes back to the desk unless someone is typing; ←/→ move the focused postcard. On a postcard's back Esc turns it
   *  back over (a field being typed in only lets go), ←/→ go to the next postcard (old keydown handler, T:206). */
  private key = (event: KeyboardEvent) => {
    if (!this.isConnected || this.ask || this.preview || !this.work.draft || event.defaultPrevented) return;
    // Looking it over: Esc is "Not yet" (not while it is being sent, nor while what is sent is shown); nothing else (old T:206).
    if (this.review) { if (event.key === 'Escape' && !this.sending && !this.detail) { event.preventDefault(); this.closeReview(); } return; }
    const inside = event.composedPath()[0] as HTMLElement, typing = inside?.matches?.('input,textarea,select,[contenteditable],[contenteditable] *');
    if (this.imageOpen) {
      if (event.key === 'Escape' && !document.querySelector('dialog[open]')) { event.preventDefault(); if (typing) inside.blur(); else this.showImage(''); return; }
      if (!typing && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
        const images = this.work.draft.images, next = images[images.indexOf(this.activeImage()!) + (event.key === 'ArrowLeft' ? -1 : 1)];
        if (next) { event.preventDefault(); this.showImage(next.galleryId); }
      }
      return;
    }
    if (event.key === 'Escape' && !typing && !document.querySelector('dialog[open]')) { event.preventDefault(); this.toDesk(); return; }
    const card = inside?.closest?.('.sd-card[data-id]') as HTMLElement | null;
    if (card && (event.key === 'ArrowLeft' || event.key === 'ArrowRight') && !this.work.locked()) {
      event.preventDefault(); this.move(card.dataset.id!, event.key === 'ArrowLeft' ? -1 : 1);
      this.updateComplete.then(() => this.renderRoot.querySelector<HTMLElement>(`.sd-card[data-id="${card.dataset.id}"]`)?.focus());
    }
  };

  /** Turns a postcard over (its back), another one over, or back to all postcards (''); typed JSON is taken in first (old T:184-185). */
  private showImage(id: string) {
    try { this.work.captureMeta(); } catch (error) { this.failed(error); return; }
    const before = this.imageOpen ? this.activeImage()?.galleryId || '' : '';
    if (before === id && this.imageOpen === !!id) return;
    void this.turn(() => { if (id) this.selected = id; this.imageOpen = !!id; }, [before, id].filter(Boolean));
  }
  /** A picture's settings field: numbers stay numbers, an empty field takes the setting away; the JSON follows (old updateParameter). */
  private parameter(key: string, value: string) {
    const image = this.activeImage(), d = this.work.draft;
    if (!image || !d || this.work.locked() || !PARAMETERS.some(([name]) => name === key)) return;
    try { this.work.captureMeta(); } catch (error) { this.failed(error); return; }
    const text = value.trim(), number = Number(text), meta = image.meta ||= {};
    if (text === '') delete meta[key];
    else meta[key] = ['steps', 'cfgScale', 'denoise', 'clipSkip', 'seed'].includes(key) && Number.isFinite(number) && (key !== 'seed' || Number.isSafeInteger(number)) ? number : text;
    this.work.metadata.set(d.id + ':' + image.galleryId, JSON.stringify(meta, null, 2));
    this.work.markDirty();
  }
  private backActions() {
    const image = () => this.activeImage()!, edit = (apply: (image: DraftImage, d: Draft) => void) => this.change(d => { const one = this.activeImage(); if (one) apply(one, d); });
    return {
      close: () => this.showImage(''), image: (id: string) => this.showImage(id),
      text: (name: 'positive' | 'negative', value: string) => edit(one => { one[name] = value; }),
      parameter: (key: string, value: string) => this.parameter(key, value),
      meta: (text: string) => { const d = this.work.draft; if (!d || this.work.locked()) return; this.work.metadata.set(d.id + ':' + image().galleryId, text); this.work.markDirty(); },
      resource: (index: number, key: 'weight' | 'included' | 'versionId' | 'type', value: string | boolean) => edit(one => {
        const row = one.resources[index];
        if (!row) return;
        const next = key === 'included' ? value : key === 'type' ? value : value ? Number(value) : null;
        if (key === 'versionId' && row.versionId !== next) { row.name = ''; row.versionName = ''; row.type = ''; }
        (row as Record<string, unknown>)[key] = next;
      }),
      removeResource: (index: number) => edit(one => { one.resources.splice(index, 1); }),
      addResource: () => edit(one => { one.resources.push({ versionId: '' as unknown as null, type: 'lora', weight: null, included: true, name: '', versionName: '' }); }),
      applyResources: async () => {
        if (this.work.locked() || !this.activeImage()) return;
        if (!await this.question({ title: tr('askApply'), text: tr('applyText'), yes: tr('applyYes') })) return;
        try { this.work.captureMeta(); } catch (error) { this.failed(error); return; }
        edit((source, d) => { for (const other of d.images) if (other.galleryId !== source.galleryId) other.resources = JSON.parse(JSON.stringify(source.resources)); });
      },
      findResource: () => {
        if (this.work.locked() || !this.activeImage()) return;
        try { this.work.captureMeta(); } catch (error) { this.failed(error); return; }
        this.stampsOpen = true; this.tick++;
        void this.updateComplete.then(() => this.renderRoot.querySelector<StudioStampsWindow>('awiw-studio-stamps')?.start());
      },
      toggleMeta: () => edit(one => { one.hideMeta = !one.hideMeta; }),
      move: (id: string, by: number) => { try { this.work.captureMeta(); } catch (error) { this.failed(error); return; } this.move(id, by); },
      gallery: (id: string) => this.context.openGallery(id),
      removeImage: (id: string) => {
        if (this.work.locked()) return;
        // The card goes back into the pile as it leaves: it turns over on its way out (old redraw with state.vt.flip).
        void this.turn(() => { this.change(d => { d.images = d.images.filter(one => one.galleryId !== id); if (d.coverId === id) d.coverId = ''; }); this.imageOpen = false; }, [id]);
      },
      expand: (id: string) => { this.preview = id; this.tick++; },
    };
  }
  /** What the stamp window asks: the stamps on the turned postcard, and putting one on (old choose-resource, T:212). */
  private stampsHost = {
    chosen: () => (this.activeImage()?.resources || []).map(r => Number(r.versionId)),
    choose: (version: { id: number; type?: string; modelName?: string; name?: string; thumbnailUrl?: string }) => {
      const image = this.activeImage();
      if (!image || this.work.locked()) return false;
      if (image.resources.length >= 20) { this.failed(new Error(tr('stampsFull'))); return false; }
      if (!image.resources.some(r => Number(r.versionId) === Number(version.id))) {
        this.change(() => { image.resources.push({ versionId: version.id, type: version.type || '', weight: null, included: true, name: version.modelName || '', versionName: version.name || '' }); });
        this.previews.set(Number(version.id), version.thumbnailUrl || null);
      }
      return true;
    },
    close: () => { this.stampsOpen = false; this.tick++; },
  };
  /** The front full size over the whole window (a video plays); a click or Esc closes it (old TV:128). */
  private previewWindow() {
    const one = this.work.draft?.images.find(row => row.galleryId === this.preview);
    if (!one) return nothing;
    const close = () => { this.preview = ''; this.tick++; }, file = `/api/gallery/images/${encodeURIComponent(one.galleryId)}/file`;
    return html`<dialog class="sd-preview ${one.mediaType === 'video' ? 'sd-preview-video' : ''}" @cancel=${(event: Event) => { event.preventDefault(); close(); }}>${one.mediaType === 'video'
      ? html`<video src=${file} controls autoplay playsinline preload="metadata" aria-label=${one.name}></video><button type="button" class="sd-preview-close" aria-label=${tr('close')} @click=${close}>×</button>`
      : html`<button type="button" aria-label=${tr('close')} @click=${close}><img src=${file} alt=${one.name}></button>`}</dialog>`;
  }

  private postActions() {
    const work = this.work;
    return {
      desk: this.toDesk, pick: (video: boolean) => this.pick(video),
      // A postcard's back (its prompt, settings and stamps) comes in the next round; the card does not turn over yet.
      image: (id: string) => this.showImage(id),
      field: (name: 'title' | 'detail' | 'modelVersionId', value: string) => this.change(d => { if (name === 'modelVersionId') d.modelVersionId = value ? Number(value) : null; else d[name] = value; }),
      addTags: (text: string) => this.change(d => {
        const max = d.kind === 'article' ? 100 : 5;
        for (const tag of text.split(',').map(word => word.trim()).filter(Boolean)) if (d.tags.length < max && !d.tags.some(old => old.toLowerCase() === tag.toLowerCase())) d.tags.push(tag);
      }),
      removeTag: (index: number) => this.change(d => { d.tags.splice(index, 1); }),
      save: () => { work.save().catch(() => {}); },
      recoveryCopy: () => { const d = work.draft; if (d) download({ format: 'awiw-web-studio-recovery-v1', draft: d, metadata: Object.fromEntries(work.metadata) }, (d.title || 'studio-draft') + '-recovery.json'); },
      useSaved: async () => {
        const d = work.draft;
        if (!d || !await this.question({ title: tr('askUseSaved'), text: tr('useSavedText'), yes: tr('useSaved') })) return;
        await this.run(async () => { const latest = await readDraft(d.id); work.forget(d.id); return latest; });
      },
      duplicate: () => this.run(async () => { if (work.dirty && !work.locked()) await work.save(); return duplicateDraft(work.draft!.id); }),
      exportFile: async () => {
        const d = work.draft;
        if (!d) return;
        try { if (work.dirty && !work.locked()) await work.save(); download(await exportDraft(d.id), (d.title || 'studio-draft') + '.json'); } catch (error) { this.failed(error); }
      },
      remove: async () => {
        const d = work.draft;
        if (!d || !await this.question(removeQuestion(d))) return;
        await this.run(async () => {
          // As the old screen: what is waiting is not saved, only a save already on its way is let finish (old T:196).
          await work.settle();
          await removeDraft(d.id); work.forget(d.id); this.pendingId = '';
          await this.turn(() => work.close());
        });
      },
      dragStart: (id: string) => { this.dragged = id; }, drop: (id: string) => this.drop(id), dragEnd: () => { this.dragged = ''; },
      failed: (src: string) => { this.unavailable.add(src); this.tick++; }, loaded: (src: string) => { if (this.unavailable.delete(src)) this.tick++; },
    };
  }

  private notice() {
    const failure = this.list.error;
    if (!this.error && !failure) return nothing;
    return html`${this.error ? html`<p class="sd-notice" role="alert">${this.error}</p>` : nothing}${failure ? html`<p class="sd-notice" role="alert">${failure.message}
      <button type="button" class="sd-t" ?disabled=${this.retrying} @click=${this.retry}>${tr('readAgain')}</button></p>` : nothing}`;
  }
  /** A question as a small card in the middle of the page, its postcards fanned on top (old TV:121-126, CHG-281). */
  private askCard() {
    const a = this.ask;
    if (!a) return nothing;
    const cards = (a.cards || []).slice(0, 3);
    return html`<dialog class="sd-ask-veil" aria-label=${a.title} @cancel=${(event: Event) => { event.preventDefault(); a.answer(false); }} @click=${(event: Event) => { if (event.target === event.currentTarget) a.answer(false); }}>
      <div class="sd-ask ${a.danger ? 'is-danger' : ''}" role="alertdialog" aria-label=${a.title}>
        ${cards.length ? html`<div class="sd-ask-fan" style="--n:${cards.length}">${cards.map((image, i) => html`<span style="--i:${i}"><img src=${thumbUrl(image.galleryId)} alt="">${image.mediaType === 'video' ? html`<b>▶</b>` : nothing}</span>`)}</div>` : nothing}
        <h2>${a.title}</h2>${a.text ? html`<p>${a.text}</p>` : nothing}
        ${a.facts?.length ? html`<dl class="sd-ask-facts">${a.facts.map(([k, v]) => html`<div><dt>${k}</dt><dd>${v}</dd></div>`)}</dl>` : nothing}
        ${a.input !== undefined ? html`<input class="sd-field sd-ask-input" maxlength="80" aria-label=${a.title} placeholder=${a.input}>` : nothing}
        <div class="sd-ask-bar"><button type="button" class="sd-ask-no" @click=${() => a.answer(false)}>${a.no || tr('cancel')}</button><button type="button" class="sd-ask-yes" @click=${() => {
          const words = this.renderRoot.querySelector<HTMLInputElement>('.sd-ask-input')?.value.trim();
          if (a.input === undefined) a.answer(true); else if (words) a.answer(words); }}>${a.yes}</button></div>
      </div></dialog>`;
  }

  render() {
    const rows = this.list.data?.items || [], loading = !this.list.data && !this.list.error || this.retrying, ko = getLocale() === 'ko', d = this.work.draft;
    const actions = { kind: (kind: DraftKind) => { this.kind = kind; }, query: (words: string) => { this.query = words; }, open: this.open, create: this.create, importFile: this.chooseImport, retry: this.retry };
    const view = { work: this.work, busy: this.busy, ko, domain: visitDomain.get(), unavailable: this.unavailable }, on = this.postActions();
    const send = { review: this.lookOver, recover: this.recover };
    return html`<div class="sd" data-view=${d ? (this.review ? 'review' : d.kind === 'article' ? 'article' : this.imageOpen ? 'image' : 'post') : 'desk'} data-locked=${!!d && this.work.locked()}>
      ${this.notice()}
      ${d && this.review ? reviewView(this.review, d, this.busy, ko, { close: this.closeReview, send: this.send, detail: () => { this.detail = true; } })
        : d?.kind === 'images' && this.imageOpen && this.activeImage() ? back({ work: this.work, image: this.activeImage()!, previews: this.previews }, this.backActions())
        : d?.kind === 'images' ? post(view, { ...on, ...send })
        : d?.kind === 'article' ? this.letter.view(ko, this.busy, { desk: this.toDesk, addTags: on.addTags, removeTag: on.removeTag, tools: tools(view, on, () => this.letter.format('undo')), ...send })
        : desk({ rows, loading, error: this.list.error?.message || '', kind: this.kind, query: this.query, busy: this.busy, moving: this.pendingId }, actions, ko)}
      ${this.askCard()}${this.previewWindow()}
      <awiw-studio-review .review=${this.detail ? this.review : null} .close=${() => { this.detail = false; }}></awiw-studio-review>
      <awiw-studio-stamps .open=${this.stampsOpen && this.imageOpen} .host=${this.stampsHost}></awiw-studio-stamps>
      <input type="file" accept="application/json,.json" hidden @change=${this.imported}>
    </div>`;
  }
}
customElements.define('awiw-civitai-studio', CivitaiStudio);
