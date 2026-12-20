// A letter (an article): the sheet of paper with its cover, serif title and body, the margin with its contents, and the envelope
// on the right with the category, rating, tags, files put in with it and the templates (old src/civitai-studio-view.js:96-117,
// src/civitai-studio.js:58-71,188-235,262-306, src/studio-article-tools.js, src/studio-title-sizing.js).
// The body editor (editor/editor.ts) is made once per draft and kept: Lit draws the page around a host it never rebuilds, and the
// editor's own dom is put into that host again (letter → desk → letter shows the same node). The format bar, the "/" menu and
// the block gutter are placed directly on the drawn page, never through a redraw (old createStudioArticleTools).
import { html, nothing } from 'lit';
import { live } from 'lit/directives/live.js';
import { ref } from 'lit/directives/ref.js';
import { unsafeHTML } from 'lit/directives/unsafe-html.js';
import { getLocale } from '../../../shared/i18n.js';
import { renderStudioMarkdown } from '../../../shared/studio-markdown.js';
import { categoryList, refreshCategories, saveTemplate, templateList } from '../../data/civitai-studio.ts';
import type { Draft, StudioTemplate } from '../../data/civitai-studio-types.ts';
import { failureOf } from '../../data/live.ts';
import { stamp } from './desk.ts';
import { createLetterEditor, type LetterEditor } from './editor/editor.ts';
import type { DraftWork } from './save.ts';
import { sendArea, type SendActions } from './send.ts';
import { tr } from './text.ts';
import { articleStats, bytes, suggestedTags } from './view.ts';

const RATINGS = ['PG', 'PG13', 'R', 'X', 'XXX'];
const FORMATS: [string, string, string][] = [['h2', 'fHeading', 'fHeading2'], ['bold', 'B', 'fBold'], ['italic', 'I', 'fItalic'], ['strike', 'S', 'fStrike'], ['inline-code', '</>', 'fCode'], ['link', 'fLink', 'fLinkInsert'], ['quote', 'fQuote', 'fQuoteBlock']];
const MORE: [string, string][] = [['undo', 'fUndo'], ['redo', 'fRedo'], ['h1', 'fH1'], ['h3', 'fH3'], ['paragraph', 'fPlain'], ['bullet-list', 'fBullet'], ['numbered-list', 'fNumbered'], ['unlink', 'fUnlink'], ['code-block', 'fCodeBlock'], ['horizontal-rule', 'fDivider']];
const BLOCKS: [string, string, string][] = [['paragraph', 'bText', 'file'], ['h1', 'fH1', 'file'], ['h2', 'fHeading2', 'file'], ['h3', 'fH3', 'file'], ['bullet-list', 'fBullet', 'list'], ['numbered-list', 'fNumbered', 'list'],
  ['quote', 'fQuote', 'feather'], ['code-block', 'bCodeBlock', 'command'], ['horizontal-rule', 'bDivider', 'remove-formatting'], ['image', 'bImage', 'image'], ['model-link', 'bModelLink', 'link']];
const templateName = (t: StudioTemplate) => getLocale() === 'ko' ? t.nameKo || t.name : t.name;
const templateContent = (t: StudioTemplate) => getLocale() === 'ko' ? t.contentKo || t.content : t.content;
const picture = (id: string) => `/api/gallery/images/${encodeURIComponent(id)}/file`;

/** What the letter asks of the studio: the open draft and its saving, and the changes that go through the server. */
type LetterHost = {
  work: DraftWork; root(): ShadowRoot | null; redraw(): void; busy(): boolean;
  change(apply: (d: Draft) => void): void; pick(purpose: 'cover' | 'body'): void; clearCover(): void;
  attach(file: File): void; removeAttachment(id: string): void; question(ask: { title: string; text?: string; yes: string; input?: string }): Promise<string | boolean>;
};

/** The letter's own state beside the draft: the kept editor, the chosen template, the categories asked for, the link window. */
export class Letter {
  editor: LetterEditor | null = null;
  private editorId = '';
  private written = '';
  private active: string[] = [];
  private stop: AbortController | null = null;
  private frame = 0;
  private blockIndex = 0;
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
  drop() { this.stop?.abort(); this.stop = null; this.editor?.destroy(); this.editor = null; this.editorId = ''; this.written = ''; this.active = []; this.link = null; this.titleWatch?.disconnect(); this.titleWatch = null; this.titled = null; }

  private hostNode: HTMLElement | null = null;
  private place = (node?: Element) => { this.hostNode = node instanceof HTMLElement ? node : null; };
  /** After each drawing: the kept editor goes into its host; it is made only for another draft, follows the lock and the pictures,
   *  and takes the draft's words only when they came from elsewhere (the saved version, a template). */
  sync() {
    const d = this.host.work.draft, node = this.hostNode;
    if (!node?.isConnected || d?.kind !== 'article') return;
    if (this.editor && this.editorId !== d.id) this.drop();
    if (!this.editor) {
      const id = d.id;
      this.editorId = id; this.written = d.content;
      this.editor = createLetterEditor(node, { content: d.content, images: d.images, readOnly: this.host.work.locked(), label: tr('articleBody'), placeholder: tr('startWriting'),
        imageLabels: { width: tr('width'), reset: tr('reset'), resize: tr('resizeImage'), auto: tr('auto'), invalid: tr('widthInvalid') },
        onChange: content => { if (this.host.work.draft?.id !== id) return; this.written = content; this.host.change(draft => { draft.content = content; }); },
        onSelection: active => { if (active.join() !== this.active.join()) { this.active = active; this.host.redraw(); } this.soon(); } });
      this.listen();
    } else {
      if (this.editor.dom.parentNode !== node) node.append(this.editor.dom);
      this.editor.setImages(d.images); this.editor.setReadOnly(this.host.work.locked());
      if (this.written !== d.content && !this.editor.isComposing() && this.editor.setContent(d.content)) this.written = d.content;
    }
    this.soon();
  }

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

  private editable() { const s = this.editor?.getSelection(); return !!s && !s.readOnly && !s.composing; }
  private selection() { const root = this.host.root() as (ShadowRoot & { getSelection?: () => Selection | null }) | null; return root?.getSelection?.() || document.getSelection(); }
  private soon = () => { cancelAnimationFrame(this.frame); this.frame = requestAnimationFrame(() => this.refresh()); };

  /** Places the format bar over the chosen words (above them, or under when there is no room: old −height−8), the gutter beside
   *  the block under the pointer, and marks the heading the cursor is in (old createStudioArticleTools.refresh). */
  private refresh() {
    const root = this.host.root(), editor = this.editor, surface = root?.querySelector<HTMLElement>('.sd-surface');
    if (!editor || !surface?.isConnected) return;
    const bar = root!.querySelector<HTMLElement>('.sd-bar-format'), gutter = root!.querySelector<HTMLElement>('.sd-gutter'), reader = root!.querySelector<HTMLElement>('.sd-doc') || surface;
    const at = editor.getSelection(), range = this.selection();
    for (const item of root!.querySelectorAll<HTMLElement>('.sd-outline button')) item.setAttribute('aria-current', String(Number(item.dataset.i) === at?.blockIndex));
    const chosen = !!range && !range.isCollapsed && editor.dom.contains(range.anchorNode) && editor.dom.contains(range.focusNode) && this.editable();
    if (bar) {
      bar.hidden = !chosen;
      if (chosen) {
        const rect = range!.getRangeAt(0).getBoundingClientRect(), bounds = surface.getBoundingClientRect(), page = reader.getBoundingClientRect();
        const height = bar.offsetHeight || 40, width = bar.offsetWidth || Math.min(600, bounds.width), minTop = page.top + 8, maxTop = Math.max(minTop, page.bottom - height - 8), above = rect.top - height - 8;
        const top = Math.max(minTop, Math.min(maxTop, above >= minTop ? above : rect.bottom + 8)), minLeft = page.left + 8, maxLeft = Math.max(minLeft, page.right - width - 8);
        bar.style.top = top - bounds.top + 'px'; bar.style.left = Math.max(minLeft, Math.min(maxLeft, rect.left)) - bounds.left + 'px';
      }
    }
    if (gutter) {
      const blocks = editor.getBlocks(), item = blocks[this.blockIndex] || blocks[at?.blockIndex || 0], node = item?.dom as HTMLElement | null;
      gutter.hidden = !this.editable() || !item;
      if (node?.getBoundingClientRect) gutter.style.top = Math.max(0, node.getBoundingClientRect().top - surface.getBoundingClientRect().top) + 'px';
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
    editor.dom.addEventListener('dragover', event => { if (this.dragged >= 0 && this.editable()) event.preventDefault(); }, { signal });
    editor.dom.addEventListener('drop', event => { const item = blockAt(event.target), from = this.dragged; this.dragged = -1; if (from < 0 || !item || !this.editable()) return; event.preventDefault(); editor.moveBlock(from, item.index); this.soon(); }, { signal });
    document.addEventListener('selectionchange', this.soon, { signal });
    document.addEventListener('dragend', () => { this.dragged = -1; }, { signal });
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
    return html`<dialog class="sd-ask-veil" aria-label=${tr(link.model ? 'modelLinkTitle' : 'linkTitle')} @cancel=${(event: Event) => { event.preventDefault(); close(); }} @click=${(event: Event) => { if (event.target === event.currentTarget) close(); }}>
      <form class="sd-ask sd-linkform" @submit=${submit}><h2>${tr(link.model ? 'modelLinkTitle' : 'linkTitle')}</h2>
        <input class="sd-field" name="url" type="url" required aria-label=${tr('address')} placeholder=${link.model ? 'https://civitai.com/models/…' : 'https://'} .value=${link.url}>
        ${link.model ? html`<input class="sd-field" name="label" maxlength="200" aria-label=${tr('linkWords')} placeholder=${tr('modelAndVersion')}>` : nothing}
        ${link.error ? html`<p class="sd-warn" role="alert">${link.error}</p>` : nothing}
        <div class="sd-ask-bar"><button type="button" class="sd-ask-no" @click=${close}>${tr('cancel')}</button><button class="sd-ask-yes">${tr('putLink')}</button></div></form></dialog>`;
  }

  view(ko: boolean, busy: boolean, actions: { desk(): void; tools: unknown; addTags(text: string): void; removeTag(index: number): void } & SendActions) {
    const work = this.host.work, d = work.draft!, locked = work.locked(), cover = d.images.find(image => image.galleryId === d.coverId), stats = articleStats(d.content);
    const kept = categoryList.get(), categories = [...kept.data?.items || []];
    if (d.category && !categories.some(c => c.id === d.category!.id)) categories.unshift(d.category);
    const templates = templateList.get(), chosen = templates.data?.items.find(t => t.id === this.templateChoice);
    const headings = (this.editor?.getBlocks() || []).filter(row => row.type === 'heading'), suggestions = suggestedTags(d.content, d.tags);
    const lights = [{ ok: !!d.coverId, label: tr('lightCover') }, { ok: stats.characters > 0, label: tr('lightBody') }, { ok: !!d.category, label: tr('lightCategory') }, { ok: !!d.rating, label: tr('lightRating') }];
    const fmt = (action: string, label: string, title: string) => html`<button type="button" class="sd-fb" data-format=${action} aria-label=${title} title=${title} aria-pressed=${['undo', 'redo', 'unlink', 'horizontal-rule'].includes(action) ? nothing : String(this.active.includes(action))}
      ?disabled=${locked} @click=${() => this.format(action)}>${action === 'bold' ? html`<b>B</b>` : action === 'italic' ? html`<i>I</i>` : action === 'strike' ? html`<s>S</s>` : label}</button>`;
    const key = (event: KeyboardEvent) => { const field = event.target as HTMLInputElement; if (event.isComposing || !['Enter', ','].includes(event.key)) return; event.preventDefault(); if (locked) return; actions.addTags(field.value); field.value = ''; };
    const set = (apply: (draft: Draft) => void) => () => this.host.change(apply);
    const remote = !!(d.remote as { id?: unknown } | null)?.id;
    return html`<section class="sd-page">
      <button type="button" class="sd-t sd-back" @click=${actions.desk}>← ${tr('toDesk')}</button>
      <div class="sd-sheet sd-onpaper"><i class="sd-rule"></i><div class="sd-doc" @scroll=${this.soon}><div class="sd-docin">
        ${d.error ? html`<p class="sd-warn" role="alert">${d.error}</p>` : nothing}
        <button type="button" class="sd-cover ${cover ? '' : 'is-empty'}" ?disabled=${locked} @click=${() => this.host.pick('cover')}>${cover ? html`<img src=${picture(cover.galleryId)} alt=${cover.name}>`
          : html`<strong>${tr('chooseCover')}</strong><span>${tr('coverNote')}</span>`}</button>
        <aside class="sd-margin"><small>${tr('contents')}</small><nav class="sd-outline" aria-label=${tr('articleContents')}>${headings.map(row => html`<button type="button" data-i=${row.index} data-level=${row.level ?? 1}
          title=${row.text || tr('untitledHeading')} @click=${() => { this.editor?.selectBlock(row.index); this.soon(); }}>${row.text || tr('untitledHeading')}</button>`)}</nav></aside>
        ${cover ? html`<p class="sd-covercap">${tr('cover')} · ${cover.width} × ${cover.height} <button type="button" class="sd-t sd-link" ?disabled=${locked} @click=${() => this.host.pick('cover')}>${tr('change')}</button><button type="button" class="sd-t" ?disabled=${locked || busy} @click=${this.host.clearCover}>${tr('removeFile')}</button></p>` : nothing}
        <p class="sd-byline">${stats.minutes ? tr('readTime', { n: stats.minutes }) + ' · ' + tr('images') + ' ' + stats.images : tr('yourArticle')}</p>
        <fieldset class="sd-title"><textarea ${ref(this.title)} rows="1" maxlength="100" aria-label=${tr('articleTitle')} placeholder=${tr('titleOfArticle')} .value=${live(d.title)} ?disabled=${locked}
          @keydown=${(event: KeyboardEvent) => { if (event.key === 'Enter' && !event.isComposing) event.preventDefault(); }}
          @input=${(event: Event) => { const field = event.target as HTMLTextAreaElement; this.title(field); this.host.change(draft => { draft.title = field.value; }); }}></textarea></fieldset>
        <div class="sd-surface">
          <div class="sd-gutter" hidden><button type="button" data-writing="insert" aria-label=${tr('insertHere')} title=${tr('insertHere')} @mousedown=${(e: Event) => e.preventDefault()} @click=${() => this.menu(false)}>+</button><button type="button" data-writing="move"
            aria-label=${tr('moveBlock')} title=${tr('moveBlock')} draggable="true" @mousedown=${(e: Event) => e.preventDefault()} @click=${() => this.menu(true)}
            @dragstart=${(event: DragEvent) => { if (!this.editable()) { event.preventDefault(); return; } this.dragged = this.blockIndex; event.dataTransfer?.setData('text/plain', 'awiw-article-block'); if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move'; }}>⋮⋮</button></div>
          <div class="sd-rich" ${ref(this.place)}></div>
          <div class="sd-bar-format" hidden role="toolbar" aria-label=${tr('textFormat')} @mousedown=${(e: Event) => { if ((e.target as HTMLElement).closest('button, summary')) e.preventDefault(); }}>
            <div class="sd-fmain">${FORMATS.map(([action, label, title]) => fmt(action, label.length > 3 ? tr(label) : label, tr(title)))}</div>
            <details class="sd-fmore"><summary aria-label=${tr('more')} title=${tr('more')}>${tr('moreShort')}</summary><div>${MORE.map(([action, label]) => fmt(action, tr(label), tr(label)))}<button type="button" class="sd-fb"
              ?disabled=${locked} @click=${() => this.host.pick('body')}>${tr('pictureFromLibrary')}</button></div></details></div>
          <div class="sd-blockmenu" hidden @mousedown=${(e: Event) => e.preventDefault()}>${BLOCKS.map(([kind, label, icon]) => html`<button type="button" class="sd-fb" data-block=${kind} @click=${() => this.block(kind)}><img class="icon" src="/public/icons/${icon}.svg" alt="">${tr(label)}</button>`)}
            <button type="button" class="sd-fb" data-block="up" hidden @click=${() => this.block('up')}><img class="icon" src="/public/icons/chevron-up.svg" alt="">${tr('moveUp')}</button><button type="button" class="sd-fb" data-block="down" hidden
              @click=${() => this.block('down')}><img class="icon" src="/public/icons/chevron-down.svg" alt="">${tr('moveDown')}</button></div>
        </div></div></div></div>
      <aside class="sd-right"><p class="sd-cap">${tr('letterFront')}</p>
        <div class="sd-env sd-onpaper" data-side="addr" data-writing><div class="sd-face"><small>${tr('toArticles')}</small><b class="sd-etitle">${d.title || tr('untitledArticle')}</b>
          <div class="sd-erow"><h3>${tr('category')}</h3><details class="sd-pickone" @toggle=${(event: Event) => { if ((event.target as HTMLDetailsElement).open) this.categories(); }}><summary class="sd-t ${d.category ? '' : 'sd-link'}"><span>${d.category?.name || tr('chooseOne')}</span><i></i></summary>
            <div class="sd-pickpanel"><div class="sd-words sd-choice">${categories.length ? categories.map(c => html`<button type="button" class="sd-t" aria-pressed=${String(c.id === d.category?.id)} ?disabled=${locked}
              @click=${set(draft => { draft.category = draft.category?.id === c.id ? null : c; })}>${c.name}</button>`) : html`<span class="sd-small">${this.categoryBusy ? tr('askingCategories') : tr('noCategories')}</span>`}</div>
              ${this.categoryBusy ? nothing : html`<button type="button" class="sd-t sd-quiet" @click=${() => this.askCategories()}>${this.categoryError ? tr('tryAgain') : tr('refreshList')}</button>`}</div></details></div>
          ${this.categoryError ? html`<p class="sd-warn">${this.categoryError}</p>` : nothing}
          <div class="sd-erow"><h3>${tr('rating')}</h3><div class="sd-words sd-choice">${RATINGS.map(value => html`<button type="button" class="sd-t" aria-pressed=${String(d.rating === value)} ?disabled=${locked}
            @click=${set(draft => { draft.rating = value; })}>${value === 'PG13' ? 'PG-13' : value}</button>`)}</div></div>
          <div class="sd-tags"><h3>${tr('tags')} <small>${d.tags.length} / 100</small></h3><div class="sd-tagwords">${d.tags.map((tag, index) => html`<span>${tag}<button type="button" aria-label="${tr('removeTag')} ${tag}" title=${tr('remove')}
            ?disabled=${locked} @click=${() => actions.removeTag(index)}>×</button></span>`)}${d.tags.length < 100 ? html`<input class="sd-field sd-tagadd" maxlength="60" placeholder=${tr('addTagEnter')} aria-label=${tr('addTag')} ?disabled=${locked} @keydown=${key}>` : nothing}</div></div>
          ${suggestions.length ? html`<p class="sd-suggest"><small>${tr('foundInBody')}</small>${suggestions.map(value => html`<button type="button" class="sd-t" ?disabled=${locked || d.tags.length >= 100} @click=${() => actions.addTags(value)}>+ ${value}</button>`)}</p>` : nothing}
          ${remote ? stamp(d.updatedAt, ko) : nothing}</div></div>
        <div class="sd-rightin"><h3>${tr('withLetter')}</h3>
          ${d.attachments.map(row => html`<p class="sd-attach"><span>${row.name} <small>${bytes(row.size)}</small></span><button type="button" class="sd-t" aria-label="${tr('removeFile')} ${row.name}" ?disabled=${locked || busy} @click=${() => this.host.removeAttachment(row.id)}>${tr('removeFile')}</button></p>`)}
          <label class="sd-t sd-link sd-filepick">${d.attachments.length ? tr('addAnotherFile') : tr('addFile')}<input type="file" accept=".pdf,.zip,.json,.yaml,.yml,.txt,.md,.py" hidden ?disabled=${locked || d.attachments.length >= 10}
            @change=${(event: Event) => { const input = event.target as HTMLInputElement, file = input.files?.[0]; input.value = ''; if (file) this.host.attach(file); }}></label>
          <h3>${tr('templatesHere')}</h3>
          <div class="sd-tpl">${(templates.data?.items || []).length ? templates.data!.items.map(t => html`<button type="button" class="sd-t" aria-pressed=${String(t.id === this.templateChoice)} @click=${() => { this.templateChoice = t.id; this.host.redraw(); }}>${templateName(t)}</button>`)
            : html`<span class="sd-small">${tr('noneYet')}</span>`}</div>
          ${chosen ? html`<div class="sd-tplview"><div class="sd-tplbody" tabindex="0">${unsafeHTML(renderStudioMarkdown(templateContent(chosen)))}</div><button type="button" class="sd-t sd-link" title=${tr('putTemplateNote')} ?disabled=${locked} @click=${() => this.applyTemplate()}>${tr('putTemplate')}</button></div>` : nothing}
          <button type="button" class="sd-t" @click=${() => this.keepTemplate()}>${tr('keepTemplate')}</button>
          ${templates.error ? html`<p class="sd-warn" role="alert">${tr('templatesFailed')} <button type="button" class="sd-t" @click=${() => templateList.nudge()}>${tr('tryAgain')}</button></p>` : nothing}</div>
        ${sendArea(d, busy, lights, actions)}
        <p class="sd-hint"><span>${stats.characters.toLocaleString()}${tr('characters')} · ${tr('headings')} ${stats.headings} · ${tr('images')} ${stats.images}</span><br><button type="button" class="sd-t" data-writing="insert"
          @mousedown=${(e: Event) => e.preventDefault()} @click=${() => { this.blockIndex = this.editor?.getSelection()?.blockIndex || 0; this.soon(); requestAnimationFrame(() => this.menu(false)); }}>${tr('slashHint')}</button></p></aside>
      ${actions.tools}
      ${this.linkWindow()}
    </section>`;
  }
}
