// An article, resting on the first page (its titles beside it, titles.ts), empty before its first letter, or being written: the cover, the title and the body in the middle, the contents on the left, and on the right what
// goes with it (category, rating, tags, files, templates) and the way to Civitai.
// The body editor (editor/editor.ts) is made once per draft and kept: Lit draws the page around a host it never rebuilds, and the
// editor's own dom is put into that host again (article -> first page -> article shows the same node). The format bar, the "/"
// menu and the block gutter are placed directly on the drawn page, never through a redraw.
import { html, nothing } from 'lit';
import { keyed } from 'lit/directives/keyed.js';
import { live } from 'lit/directives/live.js';
import { ref } from 'lit/directives/ref.js';
import { unsafeHTML } from 'lit/directives/unsafe-html.js';
import { getLocale } from '../../../shared/i18n.js';
import { renderStudioMarkdown } from '../../../shared/studio-markdown.js';
import { visitDomain } from '../../data/civitai-settings.ts';
import { categoryList, refreshCategories, saveTemplate, templateList } from '../../data/civitai-studio.ts';
import type { Draft, StudioTemplate } from '../../data/civitai-studio-types.ts';
import { failureOf } from '../../data/live.ts';
import { motionReduced } from '../../parts/base.ts';
import { createLetterEditor, type LetterEditor } from './editor/editor.ts';
import { foot, numberForm, sending, tagsField, type PostActions } from './post.ts';
import type { DraftWork } from './save.ts';
import { tr } from './text.ts';
import { articleStats, bytes, fileUrl, remoteId, remoteUrl, standing, suggestedTags } from './view.ts';

const RATINGS = ['PG', 'PG13', 'R', 'X', 'XXX'];
const FORMATS: [string, string, string][] = [['h2', 'fHeading', 'fHeading2'], ['bold', 'B', 'fBold'], ['italic', 'I', 'fItalic'], ['strike', 'S', 'fStrike'], ['inline-code', '</>', 'fCode'], ['link', 'fLink', 'fLinkInsert'], ['quote', 'fQuote', 'fQuoteBlock']];
const MORE: [string, string][] = [['undo', 'fUndo'], ['redo', 'fRedo'], ['h1', 'fH1'], ['h3', 'fH3'], ['paragraph', 'fPlain'], ['bullet-list', 'fBullet'], ['numbered-list', 'fNumbered'], ['unlink', 'fUnlink'], ['code-block', 'fCodeBlock'], ['horizontal-rule', 'fDivider']];
const BLOCKS: [string, string, string][] = [['paragraph', 'bText', 'file'], ['h1', 'fH1', 'file'], ['h2', 'fHeading2', 'file'], ['h3', 'fH3', 'file'], ['bullet-list', 'fBullet', 'list'], ['numbered-list', 'fNumbered', 'list'],
  ['quote', 'fQuote', 'feather'], ['code-block', 'bCodeBlock', 'command'], ['horizontal-rule', 'bDivider', 'remove-formatting'], ['image', 'bImage', 'image'], ['model-link', 'bModelLink', 'link']];
export const templateName = (t: StudioTemplate) => getLocale() === 'ko' ? t.nameKo || t.name : t.name;
const templateContent = (t: StudioTemplate) => getLocale() === 'ko' ? t.contentKo || t.content : t.content;

/** Resting on the first page, empty before its first letter, or being written. */
type Mode = 'rest' | 'blank' | 'write';
/** What the letter asks of the studio: the open draft and its saving, and the changes that go through the server. */
type LetterHost = {
  work: DraftWork; mode(): Mode; wake(): void; root(): ShadowRoot | null; redraw(): void;
  change(apply: (d: Draft) => void): void; pick(purpose: 'cover' | 'body'): void; clearCover(): void;
  attach(file: File): void; removeAttachment(id: string): void; question(ask: { title: string; text?: string; yes: string; input?: string }): Promise<string | boolean>;
};

/** Contents left, the article, what goes with it right: the article takes what the two leave, up to a good line length. */
export function columns(W: number) { const meta = Math.min(470, W * .26), left = Math.min(420, W * .215); return { meta, left, width: Math.min(820, W - left - meta - W * .047 - 70) }; }
/** How far down a sheet begins that is longer than the page. */
const TOP = 96;

/** The letter's own state beside the draft: the kept editor, the chosen template, the categories asked for, the link window. */
export class Letter {
  editor: LetterEditor | null = null;
  private sheet = 0;
  /** Which way the next sheet comes in: up from below (1), down from above (-1), or only appearing. */
  way = 0;
  private high = 1000;
  private tallWatch: ResizeObserver | null = null;
  private placed: HTMLElement | null = null;
  /** The sheet that began empty: it stays where it was begun while it is short. */
  private begun = 0;
  /** The template shown on an empty sheet while it is pointed at. */
  shown: StudioTemplate | null = null;
  private written = '';
  private active: string[] = [];
  private stop: AbortController | null = null;
  private frame = 0;
  private blockIndex = 0;
  /** The block whose handle was pressed (a fast pull is over another block before it starts), and the one being pulled. */
  private gripped = -1;
  private dragged = -1;
  private titleWatch: ResizeObserver | null = null;
  private titled: HTMLTextAreaElement | null = null;
  templateChoice = '';
  categoryBusy = false;
  categoryError = '';
  private categoryTried = false;
  /** The link window (CW9): the address, the words for a model link, its error. */
  link: { url: string; model: boolean; error: string } | null = null;
  private readonly host: LetterHost;
  constructor(host: LetterHost) { this.host = host; }

  /** The draft changed under the letter (opened, closed, or taken from the server). */
  drop() { this.stop?.abort(); this.stop = null; this.editor?.destroy(); this.editor = null; this.sheet = 0; this.tallWatch?.disconnect(); this.tallWatch = null; this.placed = null; this.written = ''; this.active = []; this.link = null; this.titleWatch?.disconnect(); this.titleWatch = null; this.titled = null; }

  private hostNode: HTMLElement | null = null;
  private place = (node?: Element) => { this.hostNode = node instanceof HTMLElement ? node : null; };
  /** After each drawing: the kept editor goes into its host; it is made only for another draft, follows the lock and the pictures,
   *  and takes the draft's words only when they came from elsewhere (the saved version, a template). */
  sync() {
    const d = this.host.work.draft, node = this.hostNode;
    if (!node?.isConnected || d?.kind !== 'article') return;
    if (this.editor && this.sheet !== this.host.work.sheet) this.drop();
    if (!this.editor) {
      const sheet = this.host.work.sheet;
      this.sheet = sheet; this.written = d.content;
      this.editor = createLetterEditor(node, { content: d.content, images: d.images, readOnly: this.host.work.locked(), label: tr('articleBody'), placeholder: tr('startWriting'),
        imageLabels: { width: tr('width'), reset: tr('reset'), resize: tr('resizeImage'), auto: tr('auto'), invalid: tr('widthInvalid') },
        onChange: content => { if (this.host.work.sheet !== sheet) return; this.written = content; this.host.change(draft => { draft.content = content; }); },
        onSelection: active => { if (active.join() !== this.active.join()) { this.active = active; this.host.redraw(); } this.soon(); } });
      this.listen(); this.host.redraw();
    } else {
      if (this.editor.dom.parentNode !== node) node.append(this.editor.dom);
      this.editor.setImages(d.images); this.editor.setReadOnly(this.host.work.locked());
      if (this.written !== d.content && !this.editor.isComposing() && this.editor.setContent(d.content)) { this.written = d.content; this.host.redraw(); }
    }
    this.settle(); this.soon();
  }

  /** Where the sheet begins: at the top while it is written on; resting, one shorter than the page stands at the middle of it. */
  private settle = () => {
    const article = this.hostNode?.closest<HTMLElement>('.sd-article'), mode = this.host.mode(), last = article?.lastElementChild as HTMLElement | null | undefined;
    if (!article || !last) return;
    const mark = this.host.root()?.querySelector<HTMLElement>('.sd-caret');
    if (mark && mode !== 'rest') mark.hidden = true;
    const tall = last.offsetTop + last.offsetHeight - (article.firstElementChild as HTMLElement).offsetTop, fresh = this.placed !== article, end = this.editor?.dom.lastElementChild as HTMLElement | null | undefined;
    if (mode === 'blank') this.begun = this.sheet; else if (mode === 'rest' || end && end.offsetTop + end.offsetHeight > this.high * .28) this.begun = 0;
    const top = this.shown ? TOP : this.begun && this.begun === this.sheet ? this.high * .3 : mode === 'write' ? TOP : Math.max(TOP, (this.high - tall) / 2);
    // A sheet that has just come stands where it belongs at once; later it moves there.
    if (fresh) article.style.transition = 'none';
    article.style.paddingTop = top + 'px';
    if (!fresh) return;
    void article.offsetTop; article.style.transition = ''; this.placed = article;
    this.tallWatch?.disconnect(); this.tallWatch = new ResizeObserver(() => { this.settle(); }); this.tallWatch.observe(last);
  };
  /** Over a resting article a cursor shows where the writing would go on when pressed. */
  private hint = (event: PointerEvent) => {
    const mark = this.host.root()?.querySelector<HTMLElement>('.sd-caret'), page = mark?.parentElement;
    if (!mark || !page) return;
    const at = this.host.mode() === 'rest' && event.type === 'pointermove' && !this.host.work.locked() ? document.caretPositionFromPoint?.(event.clientX, event.clientY, { shadowRoots: [this.host.root()!] }) : null;
    const box = at && at.offsetNode.nodeType === Node.TEXT_NODE && this.editor?.dom.contains(at.offsetNode) ? at.getClientRect() : null;
    mark.hidden = !box;
    if (!box) return;
    const from = page.getBoundingClientRect(), unit = from.width / page.offsetWidth || 1;
    Object.assign(mark.style, { left: (box.left - from.left) / unit + 'px', top: (box.top - from.top) / unit + 'px', height: box.height / unit + 'px' });
  };
  /** A copy of the sheet leaves while the next one comes. */
  leave() {
    const doc = this.host.root()?.querySelector<HTMLElement>('.sd-doc');
    if (!doc || motionReduced()) return;
    const copy = doc.cloneNode(true) as HTMLElement, top = doc.scrollTop;
    copy.className = 'sd-doc is-rest is-leaving'; copy.inert = true; copy.style.setProperty('--way', String(this.way));
    copy.querySelector('textarea')!.value = doc.querySelector('textarea')!.value;
    this.host.root()!.querySelector('.sd')!.append(copy); copy.scrollTop = top;
    setTimeout(() => copy.remove(), 260);
  }
  writeOn() { this.editor?.focusEnd(); }
  useTemplate(template: StudioTemplate) { this.shown = null; this.editor?.replaceContent(templateContent(template)); }

  /** The title grows with its words; Enter adds no line unless a word is being composed (old src/studio-title-sizing.js). */
  private title = (node?: Element) => {
    if (!(node instanceof HTMLTextAreaElement)) return;
    const fit = () => { node.style.height = 'auto'; if (node.scrollHeight > 0) node.style.height = Math.ceil(node.scrollHeight) + 'px'; };
    fit();
    if (this.titled === node) return;
    this.titled = node; this.titleWatch?.disconnect();
    let width = node.clientWidth;
    this.titleWatch = new ResizeObserver(() => { if (width !== node.clientWidth) { width = node.clientWidth; fit(); } });
    this.titleWatch.observe(node);
  };

  private editable() { const s = this.editor?.getSelection(); return this.host.mode() !== 'rest' && !!s && !s.readOnly && !s.composing; }
  private selection() { const root = this.host.root() as (ShadowRoot & { getSelection?: () => Selection | null }) | null; return root?.getSelection?.() || document.getSelection(); }
  private soon = () => { cancelAnimationFrame(this.frame); this.frame = requestAnimationFrame(() => this.refresh()); };

  /** Places the format bar over the chosen words (above them, or under when there is no room: old −height−8), the gutter beside
   *  the block under the pointer, and marks the heading the cursor is in (old createStudioArticleTools.refresh). */
  private refresh() {
    const root = this.host.root(), editor = this.editor, surface = root?.querySelector<HTMLElement>('.sd-surface');
    if (!editor || !surface?.isConnected) return;
    const bar = root!.querySelector<HTMLElement>('.sd-bar-format'), gutter = root!.querySelector<HTMLElement>('.sd-gutter'), reader = root!.querySelector<HTMLElement>('.sd-doc') || surface;
    const at = editor.getSelection(), range = this.selection();
    // The page is drawn larger or smaller than its own units: what is measured on the screen is taken back into them.
    const unit = surface.offsetWidth ? surface.getBoundingClientRect().width / surface.offsetWidth : 1;
    const at_ = (r: DOMRect) => ({ top: r.top / unit, bottom: r.bottom / unit, left: r.left / unit, right: r.right / unit, width: r.width / unit });
    // Writing, the part the cursor is in; resting, the part that is being read.
    const items = [...root!.querySelectorAll<HTMLElement>('.sd-outline button')], blocks = editor.getBlocks(), page = reader.getBoundingClientRect(), reading = page.top + page.height * .55;
    const inside = this.host.mode() === 'rest' ? (row: HTMLElement) => ((blocks[Number(row.dataset.i)]?.dom as HTMLElement | null)?.getBoundingClientRect().top ?? Infinity) < reading : (row: HTMLElement) => Number(row.dataset.i) <= (at?.blockIndex ?? -1);
    const now = items.filter(inside).at(-1);
    for (const item of items) item.setAttribute('aria-current', String(item === now));
    const chosen = !!range && !range.isCollapsed && editor.dom.contains(range.anchorNode) && editor.dom.contains(range.focusNode) && this.editable();
    if (bar) {
      bar.hidden = !chosen;
      if (chosen) {
        const rect = at_(range!.getRangeAt(0).getBoundingClientRect()), bounds = at_(surface.getBoundingClientRect()), page = at_(reader.getBoundingClientRect());
        const height = bar.offsetHeight || 40, width = bar.offsetWidth || Math.min(600, bounds.width), minTop = page.top + 8, maxTop = Math.max(minTop, page.bottom - height - 8), above = rect.top - height - 8;
        const top = Math.max(minTop, Math.min(maxTop, above >= minTop ? above : rect.bottom + 8)), minLeft = page.left + 8, maxLeft = Math.max(minLeft, page.right - width - 8);
        bar.style.top = top - bounds.top + 'px'; bar.style.left = Math.max(minLeft, Math.min(maxLeft, rect.left)) - bounds.left + 'px';
      }
    }
    if (gutter) {
      const item = blocks[this.blockIndex] || blocks[at?.blockIndex || 0], node = item?.dom as HTMLElement | null;
      gutter.hidden = !this.editable() || !item || this.host.mode() !== 'write';
      if (node?.getBoundingClientRect) gutter.style.top = Math.max(0, (node.getBoundingClientRect().top - surface.getBoundingClientRect().top) / unit) + 'px';
    }
  }

  /** The block menu under the gutter (+28, old showMenu): what to insert, or up/down when moving. */
  private menu(moving: boolean) {
    const root = this.host.root(), menu = root?.querySelector<HTMLElement>('.sd-blockmenu'), gutter = root?.querySelector<HTMLElement>('.sd-gutter');
    if (!menu || !this.editable()) return;
    this.refresh();
    const count = this.editor!.getBlocks().length;
    for (const button of menu.querySelectorAll<HTMLButtonElement>('button')) {
      const kind = button.dataset.block!, move = kind === 'up' || kind === 'down';
      button.hidden = move !== moving;
      button.disabled = kind === 'up' ? this.blockIndex === 0 : kind === 'down' ? this.blockIndex >= count - 1 : false;
    }
    menu.style.top = (parseFloat(gutter?.style.top || '') || 0) + 28 + 'px'; menu.hidden = false;
    menu.querySelector<HTMLElement>('button:not([hidden]):not(:disabled)')?.focus({ preventScroll: true });
  }
  /** Esc in a menu closes that menu only; the writing goes on. */
  private menuKey = (event: KeyboardEvent) => { if (event.key !== 'Escape') return; event.preventDefault(); this.hideMenus(); this.editor?.focus(); };
  /** The line where a pulled block will stand; none for its own place. */
  private landing(to: number) {
    const surface = this.host.root()?.querySelector<HTMLElement>('.sd-surface'), line = surface?.querySelector<HTMLElement>('.sd-landing'), node = this.editor?.getBlocks()[to]?.dom as Element | null | undefined;
    if (!surface || !line) return;
    line.hidden = !node || to === this.dragged;
    if (!node || line.hidden) return;
    const page = surface.getBoundingClientRect(), box = node.getBoundingClientRect(), unit = page.width / surface.offsetWidth || 1;
    line.style.top = ((to > this.dragged ? box.bottom : box.top) - page.top) / unit + (to > this.dragged ? 8 : -10) + 'px';
  }
  private hideMenus() { const root = this.host.root(); for (const node of root?.querySelectorAll<HTMLElement>('.sd-blockmenu, .sd-bar-format') || []) node.hidden = true; }
  private block(kind: string) {
    const editor = this.editor; if (!editor || !this.editable()) return;
    this.host.root()!.querySelector<HTMLElement>('.sd-blockmenu')!.hidden = true;
    if (kind === 'up' || kind === 'down') editor.moveBlock(this.blockIndex, this.blockIndex + (kind === 'up' ? -1 : 1));
    else if (kind === 'image') { editor.selectBlock(this.blockIndex); this.host.pick('body'); }
    else if (kind === 'model-link') { editor.insertBlock('paragraph', { afterIndex: this.blockIndex }); this.format('link', { model: true }); }
    else editor.insertBlock(kind, { afterIndex: this.blockIndex });
    this.soon();
  }

  private listen() {
    const editor = this.editor!, stop = this.stop = new AbortController(), signal = stop.signal;
    const blockAt = (target: EventTarget | null) => editor.getBlocks().find(row => row.dom === target || (row.dom as Node | null)?.contains?.(target as Node));
    editor.dom.addEventListener('pointermove', event => { const item = blockAt(event.target); if (item) { this.blockIndex = item.index; this.soon(); } }, { signal });
    editor.dom.addEventListener('keydown', event => {
      if (event.isComposing || !this.editable()) return;
      if (event.key === 'Escape') { this.hideMenus(); return; }
      const at = editor.getSelection()!, item = editor.getBlocks()[at.blockIndex];
      if (event.key === '/' && at.empty && !item?.text.trim()) { event.preventDefault(); this.blockIndex = at.blockIndex; this.menu(false); }
    }, { signal });
    // A block pulled by its handle goes to the nearest block; heard before the editor, which would drop the handle's words as text.
    const over = (event: DragEvent) => {
      if (this.dragged < 0 || !this.editable()) return -1;
      event.preventDefault(); event.stopPropagation();
      const off = (node: unknown) => { const box = (node as Element).getBoundingClientRect(); return Math.max(box.top - event.clientY, event.clientY - box.bottom, 0); };
      return editor.getBlocks().reduce((best, row) => !best || off(row.dom) < off(best.dom) ? row : best, null as ReturnType<LetterEditor['getBlocks']>[number] | null)?.index ?? -1;
    };
    editor.dom.addEventListener('dragover', event => this.landing(over(event)), { signal, capture: true });
    editor.dom.addEventListener('drop', event => { const to = over(event), from = this.dragged; if (to < 0) return; this.dragged = -1; this.landing(-1); editor.moveBlock(from, to); this.soon(); }, { signal, capture: true });
    document.addEventListener('selectionchange', this.soon, { signal });
    document.addEventListener('dragend', () => { this.dragged = -1; this.landing(-1); }, { signal });
    document.addEventListener('mousedown', event => { if (!event.composedPath().some(node => node instanceof HTMLElement && node.matches('.sd-blockmenu, .sd-gutter, [data-writing]'))) { const menu = this.host.root()?.querySelector<HTMLElement>('.sd-blockmenu'); if (menu) menu.hidden = true; } }, { signal });
    window.addEventListener('resize', this.soon, { signal });
  }

  /** A format from the bar or the menu; a link without an address opens the link window first (old formatArticle). */
  format(action: string, options: { url?: string; label?: string; model?: boolean } = {}) {
    const editor = this.editor;
    if (!editor || this.host.work.locked()) return;
    if (action === 'link' && !options.url) { this.link = { url: editor.getLink(), model: !!options.model, error: '' }; this.host.redraw(); return; }
    if (this.link) { this.link = null; this.host.redraw(); }
    editor.format(action, options);
  }

  /** The category list: what the server keeps is read first; when it holds none, Civitai is asked once (old loadCategories on opening). */
  categories() {
    const kept = categoryList.get();
    if (this.categoryTried || this.categoryBusy || !kept.data || kept.data.items.length) return;
    void this.askCategories();
  }
  async askCategories() {
    if (this.categoryBusy) return;
    this.categoryBusy = true; this.categoryTried = true; this.categoryError = ''; this.host.redraw();
    try { const list = await refreshCategories(); if (!Array.isArray(list.items) || !list.items.length) throw new Error(tr('emptyCategories')); }
    catch (error) { this.categoryError = failureOf(error).message || tr('requestFailed'); } finally { this.categoryBusy = false; this.host.redraw(); }
  }

  async applyTemplate() {
    const chosen = templateList.get().data?.items.find(t => t.id === this.templateChoice);
    if (!chosen || this.host.work.locked()) return;
    if (this.host.work.draft?.content && !await this.host.question({ title: tr('askReplaceBody'), text: tr('replaceNote'), yes: tr('replaceBody') })) return;
    this.editor?.replaceContent(templateContent(chosen));
  }
  async keepTemplate() {
    const name = String(await this.host.question({ title: tr('templateName'), yes: tr('keepAsTemplate'), input: tr('templateNamePlaceholder') }) || '').trim();
    if (name) await saveTemplate(name, this.host.work.draft?.content || '');
  }

  /** The link window (CW9, old articleLinkDialog): an address, and for a model link the words shown. */
  linkWindow() {
    const link = this.link;
    if (!link) return nothing;
    const close = () => { this.link = null; this.host.redraw(); this.editor?.focus(); };
    const submit = (event: Event) => {
      event.preventDefault();
      const form = event.target as HTMLFormElement, url = String(new FormData(form).get('url') || ''), label = String(new FormData(form).get('label') || '');
      if (!/^https?:\/\//i.test(url.trim())) { link.error = tr('badLink'); this.host.redraw(); return; }
      this.format('link', { url: url.trim(), label: label.trim() });
    };
    return html`<dialog class="sd-ask-veil" aria-label=${tr(link.model ? 'modelLinkTitle' : 'linkTitle')} @close=${close}>
      <form class="sd-ask" @submit=${submit}><h2>${tr(link.model ? 'modelLinkTitle' : 'linkTitle')}</h2>
        <input class="sd-field" name="url" type="url" required aria-label=${tr('address')} placeholder=${link.model ? 'https://civitai.com/models/…' : 'https://'} .value=${link.url}>
        ${link.model ? html`<input class="sd-field" name="label" maxlength="200" aria-label=${tr('linkWords')} placeholder=${tr('modelAndVersion')}>` : nothing}
        ${link.error ? html`<p class="sd-reason" role="alert">${link.error}</p>` : nothing}
        <div><button class="sd-go is-small sd-ask-yes">${tr('putLink')}</button><button type="button" class="sd-word sd-ask-no" @click=${close}>${tr('cancel')}</button></div></form></dialog>`;
  }

  view(busy: boolean, actions: PostActions, W: number, H: number) {
    const mode = this.host.mode(), rest = mode === 'rest', writing = mode === 'write';
    this.high = H;
    const work = this.host.work, d = work.draft!, locked = work.locked(), at = standing(d), cover = d.images.find(image => image.galleryId === d.coverId), stats = articleStats(d.content);
    const categories = [...categoryList.get().data?.items || []];
    if (d.category && !categories.some(c => c.id === d.category!.id)) categories.unshift(d.category);
    const templates = templateList.get(), chosen = templates.data?.items.find(t => t.id === this.templateChoice);
    const headings = (this.sheet === this.host.work.sheet && this.editor?.getBlocks() || []).filter(row => row.type === 'heading'), suggestions = suggestedTags(d.content, d.tags), ready = !!d.title.trim() && stats.characters > 0;
    const fmt = (action: string, label: string, title: string) => html`<button type="button" class="sd-fb" data-format=${action} aria-label=${title} title=${title} aria-pressed=${['undo', 'redo', 'unlink', 'horizontal-rule'].includes(action) ? nothing : String(this.active.includes(action))}
      ?disabled=${locked} @click=${() => this.format(action)}>${action === 'bold' ? html`<b>B</b>` : action === 'italic' ? html`<i>I</i>` : action === 'strike' ? html`<s>S</s>` : label}</button>`;
    const set = (apply: (draft: Draft) => void) => () => this.host.change(apply);
    const { meta, left, width } = columns(W);
    // Pressed anywhere, a resting article is written on: in its words the cursor stands where they were pressed.
    const focused = (event: FocusEvent) => { if (rest && (event.target as HTMLElement).closest('.sd-arttitle, .sd-rich')) this.host.wake(); };
    return html`${keyed(this.host.work.sheet, html`<div class="sd-doc ${rest ? 'is-rest' : ''} ${this.way ? 'is-coming' : ''}" @scroll=${(event: Event) => { this.soon(); this.hint(event as PointerEvent); }} @pointermove=${this.hint} @pointerleave=${this.hint}
        style="--wide:${width}px;--way:${this.way}"><div class="sd-article" @focusin=${focused} @click=${() => { if (rest) this.host.wake(); }}>
        <button type="button" class="sd-cover ${cover ? '' : 'is-empty'}" ?disabled=${locked && !rest} @click=${() => { if (!rest || !cover) this.host.pick('cover'); }}>${cover ? html`<img src=${fileUrl(cover.galleryId)} alt=${cover.name}>` : html`<b>+ ${tr('chooseCover')}</b>${rest ? nothing : html`<span>${tr('coverNote')}</span>`}`}</button>
        ${cover ? html`<p class="sd-covercap"><button type="button" class="sd-word" ?disabled=${locked} @click=${() => this.host.pick('cover')}>${tr('changeCover')}</button><button type="button" class="sd-word" ?disabled=${locked || busy} @click=${this.host.clearCover}>${tr('takeOff')}</button></p>` : nothing}
        <textarea class="sd-arttitle" ${ref(this.title)} rows="1" maxlength="100" aria-label=${tr('articleTitle')} placeholder=${tr(rest ? 'untitled' : mode === 'blank' ? 'titlePrompt' : 'titleOfArticle')} .value=${live(d.title)} ?disabled=${locked}
          @keydown=${(event: KeyboardEvent) => { if (event.key === 'Enter' && !event.isComposing) event.preventDefault(); }}
          @input=${(event: Event) => { const field = event.target as HTMLTextAreaElement; this.title(field); this.host.change(draft => { draft.title = field.value; }); }}></textarea>
        <div class="sd-surface">
          <div class="sd-gutter" hidden><button type="button" data-writing="insert" aria-label=${tr('insertHere')} title=${tr('insertHere')} @mousedown=${(e: Event) => e.preventDefault()} @click=${() => this.menu(false)}>+</button><button type="button" data-writing="move"
            aria-label=${tr('moveBlock')} title=${tr('moveBlock')} draggable="true" @pointerdown=${() => { this.gripped = this.blockIndex; }} @click=${() => this.menu(true)}
            @dragstart=${(event: DragEvent) => { if (!this.editable()) { event.preventDefault(); return; } this.dragged = this.gripped; event.dataTransfer?.setData('text/plain', 'awiw-article-block'); if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move'; }}>⋮⋮</button></div><div class="sd-landing" hidden></div>
          <div class="sd-rich" ?hidden=${!!this.shown} ${ref(this.place)}></div>${this.shown ? html`<div class="letter-body sd-shown">${unsafeHTML(renderStudioMarkdown(templateContent(this.shown)))}</div>` : nothing}
          <div class="sd-bar-format" hidden role="toolbar" aria-label=${tr('textFormat')} @keydown=${this.menuKey} @mousedown=${(e: Event) => { if ((e.target as HTMLElement).closest('button, summary')) e.preventDefault(); }}>
            <div class="sd-fmain">${FORMATS.map(([action, label, title]) => fmt(action, label.length > 3 ? tr(label) : label, tr(title)))}</div>
            <details class="sd-fmore"><summary aria-label=${tr('more')} title=${tr('more')}>${tr('more')}</summary><div>${MORE.map(([action, label]) => fmt(action, tr(label), tr(label)))}<button type="button" class="sd-fb"
              ?disabled=${locked} @click=${() => this.host.pick('body')}>${tr('pictureFromLibrary')}</button></div></details></div>
          <div class="sd-blockmenu" hidden @keydown=${this.menuKey} @mousedown=${(e: Event) => e.preventDefault()}>${BLOCKS.map(([kind, label, icon]) => html`<button type="button" class="sd-fb" data-block=${kind} @click=${() => this.block(kind)}><img class="icon" src="/public/icons/${icon}.svg" alt="">${tr(label)}</button>`)}
            <button type="button" class="sd-fb" data-block="up" hidden @click=${() => this.block('up')}><img class="icon" src="/public/icons/chevron-up.svg" alt="">${tr('moveUp')}</button><button type="button" class="sd-fb" data-block="down" hidden
              @click=${() => this.block('down')}><img class="icon" src="/public/icons/chevron-down.svg" alt="">${tr('moveDown')}</button></div>
        </div></div></div>`)}<i class="sd-caret" hidden></i>
      <nav class="sd-outline" style="width:${left - 160}px" aria-label=${tr('articleContents')}>${headings.length ? html`<small>${tr('contents')}</small>${headings.map(row => html`<button type="button" data-i=${row.index} data-level=${row.level ?? 1}
        title=${row.text || tr('untitledHeading')} @click=${() => { if (!rest) this.editor?.selectBlock(row.index); (row.dom as HTMLElement | null)?.scrollIntoView?.({ block: 'center', behavior: motionReduced() ? 'auto' : 'smooth' }); this.soon(); }}>${row.text || tr('untitledHeading')}</button>`)}` : nothing}</nav>
      <aside class="sd-meta ${writing ? '' : 'is-away'}" ?inert=${!writing} style="width:${meta}px"><div>
        <h5>${tr('category')}</h5><div class="sd-choice">${categories.length ? categories.map(c => html`<button type="button" aria-pressed=${String(c.id === d.category?.id)} ?disabled=${locked} @click=${set(draft => { draft.category = draft.category?.id === c.id ? null : c; })}>${c.name}</button>`)
          : html`<span role="status">${this.categoryBusy ? tr('askingCategories') : tr('noCategories')}</span>`}${this.categoryBusy ? nothing : html`<button type="button" class="is-quiet" title=${tr('refreshList')} aria-label=${tr('refreshList')} @click=${() => this.askCategories()}>${this.categoryError || !categories.length ? tr('tryAgain') : '↻'}</button>`}</div>
        ${this.categoryError ? html`<p class="sd-reason">${this.categoryError}</p>` : nothing}
        <h5>${tr('rating')}</h5><div class="sd-choice">${RATINGS.map(value => html`<button type="button" aria-pressed=${String(d.rating === value)} ?disabled=${locked} @click=${set(draft => { draft.rating = value; })}>${value === 'PG13' ? 'PG-13' : value}</button>`)}</div>
        <h5>${tr('tags')}</h5>${tagsField(d, locked, actions)}
        ${suggestions.length ? html`<p class="sd-suggest">${suggestions.map(value => html`<button type="button" class="sd-word is-lit" ?disabled=${locked || d.tags.length >= 100} @click=${() => actions.addTags(value)}>+ ${value}</button>`)}<span>${tr('foundInBody')}</span></p>` : nothing}
        ${sending(d, locked, actions)}
        <h5>${tr('filesAlong')}</h5>
        ${d.attachments.map(row => html`<div class="sd-model"><b>${row.name}</b><span>${bytes(row.size)}</span><button type="button" class="sd-off" title=${tr('takeOff')} aria-label="${tr('takeOff')} ${row.name}" ?disabled=${locked || busy} @click=${() => this.host.removeAttachment(row.id)}>×</button></div>`)}
        <div class="sd-line"><label class="sd-word ${locked || d.attachments.length >= 10 ? 'is-off' : ''}">+ ${tr('addFile')}<input type="file" class="sd-hidden" accept=".pdf,.zip,.json,.yaml,.yml,.txt,.md,.py" ?disabled=${locked || d.attachments.length >= 10}
          @change=${(event: Event) => { const input = event.target as HTMLInputElement, file = input.files?.[0]; input.value = ''; if (file) this.host.attach(file); }}></label><small>${tr('fileLimit')}</small></div>
        <h5>${tr('templates')}</h5><div class="sd-choice">${(templates.data?.items || []).map(t => html`<button type="button" aria-pressed=${String(t.id === this.templateChoice)} @click=${() => { this.templateChoice = this.templateChoice === t.id ? '' : t.id; this.host.redraw(); }}>${templateName(t)}</button>`)}
          <button type="button" class="is-quiet" ?disabled=${!stats.characters} @click=${() => this.keepTemplate()}>+ ${tr('keepTemplate')}</button></div>
        ${chosen ? html`<div class="sd-template" tabindex="0">${unsafeHTML(renderStudioMarkdown(templateContent(chosen)))}</div><div class="sd-line"><button type="button" class="sd-pill" title=${tr('replaceNote')} ?disabled=${locked} @click=${() => this.applyTemplate()}>${tr('putTemplate')}</button></div>` : nothing}
        ${templates.error ? html`<p class="sd-reason" role="alert">${tr('templatesFailed')} <button type="button" class="sd-word" @click=${() => templateList.nudge()}>${tr('tryAgain')}</button></p>` : nothing}
        ${d.error ? html`<p class="sd-reason" role="alert">${d.error}</p>` : nothing}
        ${at === 'local' || at === 'changed' ? html`<div class="sd-bar"><button type="button" class="sd-go" ?disabled=${busy || !ready} @click=${actions.look}>${tr(at === 'changed' ? 'sendAgain' : 'send')}</button><small class=${ready && !d.category ? 'is-warn' : ''}>${tr(!ready ? 'needsWords' : !d.category ? 'pickCategory' : at === 'changed' ? 'changesThere' : 'asDraft')}</small></div>`
          : at === 'sent' ? html`<div class="sd-bar"><a class="sd-go" href=${remoteUrl(d, visitDomain.get())} target="_blank" rel="noopener noreferrer">${tr('openOnCivitai')} ↗</a><small>${tr('articleSentNote')}</small></div>`
          : at === 'stopped' ? html`<div class="sd-bar"><button type="button" class="sd-go" ?disabled=${busy} @click=${actions.look}>${tr('goOnSending')}</button><small>${tr('stoppedArticle')}</small></div>`
          : at === 'unsure' ? html`<p class="sd-say">${tr('unsureNote')}</p>${numberForm(busy, actions, 'articles')}` : html`<p class="sd-say" role="status">${tr('goingShort')}</p>`}
        ${foot({ work, busy }, actions, html`<span>${tr('articleCounts', { n: stats.characters.toLocaleString(), minutes: stats.minutes })}</span>${at === 'changed' && remoteId(d) ? html`<a class="sd-word" href=${remoteUrl(d, visitDomain.get())} target="_blank" rel="noopener noreferrer">${tr('openOnCivitai')} ↗</a>` : nothing}`)}
        <div class="sd-foot"><button type="button" class="sd-word" ?disabled=${locked} @click=${() => this.format('undo')}>${tr('fUndo')}</button><button type="button" class="sd-word" data-writing="insert" ?disabled=${locked}
          @mousedown=${(e: Event) => e.preventDefault()} @click=${() => { this.blockIndex = this.editor?.getSelection()?.blockIndex || 0; this.soon(); requestAnimationFrame(() => this.menu(false)); }}>${tr('slashHint')}</button></div>
      </div></aside>`;
  }
}
