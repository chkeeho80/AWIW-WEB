// The letter's body editor: one persistent ProseMirror view per draft (old src/studio-rich-editor.js, moved here so the
// app bundle binds prosemirror and markdown-it directly). Keep the object across redraws, autosave answers and IME
// composition: the studio shows its dom through a slot (place.ts) and never rebuilds it.
import MarkdownIt from 'markdown-it';
import { Fragment, Schema, type Mark, type MarkType, type Node as PMNode, type NodeType } from 'prosemirror-model';
import { EditorState, NodeSelection, Selection, TextSelection, type Command, type Transaction } from 'prosemirror-state';
import { EditorView, type NodeView } from 'prosemirror-view';
import { baseKeymap, chainCommands, createParagraphNear, exitCode, lift, setBlockType, toggleMark, wrapIn } from 'prosemirror-commands';
import { closeHistory, history, redo, undo } from 'prosemirror-history';
import { InputRule, inputRules, textblockTypeInputRule, undoInputRule, wrappingInputRule } from 'prosemirror-inputrules';
import { keymap } from 'prosemirror-keymap';
import { defaultMarkdownParser, defaultMarkdownSerializer, MarkdownParser, MarkdownSerializer, schema as markdownSchema } from 'prosemirror-markdown';
import { liftListItem, sinkListItem, splitListItem, wrapInList } from 'prosemirror-schema-list';
import { formatStudioImageReference, parseStudioImageReference, studioImageWidth, STUDIO_IMAGE_MIN_WIDTH, STUDIO_IMAGE_MAX_WIDTH } from '../../../../shared/studio-image-reference.js';

interface EditorImage { galleryId: string; name?: string }
interface EditorBlock { index: number; pos: number; size: number; type: string; level: number | null; text: string; dom: globalThis.Node | null }
interface EditorSelection { from: number; to: number; empty: boolean; blockIndex: number; composing: boolean; readOnly: boolean }
interface ImageLabels { width: string; reset: string; resize: string; auto: string; invalid: string }
interface EditorOptions {
  content?: string; images?: EditorImage[]; readOnly?: boolean; label?: string; placeholder?: string; imageLabels?: Partial<ImageLabels>;
  onChange?: (markdown: string) => void; onSelection?: (active: string[]) => void;
}
export interface LetterEditor {
  dom: HTMLElement;
  getBlocks(): EditorBlock[];
  getSelection(): EditorSelection | null;
  selectBlock(index: number): boolean;
  insertBlock(kind: string, options?: { afterIndex?: number }): boolean;
  moveBlock(index: number, targetIndex: number): boolean;
  getMarkdown(): string;
  setContent(markdown: string): boolean;
  replaceContent(markdown: string): boolean;
  setImages(next: EditorImage[]): void;
  setReadOnly(value: boolean): void;
  focus(): void;
  /** Writes on after the last word. */
  focusEnd(): void;
  getLink(): string;
  format(action: string, options?: { url?: string; label?: string }): boolean;
  insertImage(id: string, alt?: string): boolean;
  isComposing(): boolean;
  destroy(): void;
}

const galleryId = (value: unknown) => parseStudioImageReference(value)?.id || null;
const imagePath = (id: string) => `/api/gallery/images/${encodeURIComponent(id)}/file`;
function safeLink(value: unknown): string | null {
  try {
    const url = new URL(String(value || '').trim());
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}

export function createLetterEditor(host: HTMLElement, { content = '', images = [], onChange = () => {}, onSelection = () => {}, readOnly = false, label = 'Article body', placeholder = 'Start writing your article…', imageLabels = {} }: EditorOptions = {}): LetterEditor {
  let attachedImages = new Map<string, EditorImage>(), imageSignature = '', locked = Boolean(readOnly), destroyed = false, selectionSignature = '';
  const imageViews = new Set<ImageView>();
  const imageText: ImageLabels = { width: 'Width (px)', reset: 'Reset', resize: 'Drag to resize image', auto: 'Auto', invalid: `Enter a whole width from ${STUDIO_IMAGE_MIN_WIDTH} to ${STUDIO_IMAGE_MAX_WIDTH} px.`, ...imageLabels };
  function updateImages(next: EditorImage[]) {
    attachedImages = new Map((Array.isArray(next) ? next : []).filter(image => /^[a-zA-Z0-9_-]+$/.test(String(image.galleryId || ''))).map(image => [String(image.galleryId), image]));
    const signature = JSON.stringify(Array.from(attachedImages, ([id, image]) => [id, image.name || '']));
    const changed = signature !== imageSignature; imageSignature = signature; return changed;
  }
  updateImages(images);

  function pastedImage(element: HTMLElement) {
    const src = element.getAttribute('src') || '';
    let id = galleryId(src) || element.getAttribute('data-studio-gallery-id');
    if (!id) id = src.match(/^\/api\/gallery\/images\/([a-zA-Z0-9_-]+)\/file$/)?.[1] ?? null;
    if (!id || !attachedImages.has(id)) return false;
    const width = parseStudioImageReference(src)?.width || studioImageWidth(element.getAttribute('data-studio-image-width') || element.getAttribute('width'));
    return { src: `gallery:${id}`, width, alt: element.getAttribute('alt') || '', title: null };
  }

  const imageSpec = markdownSchema.spec.nodes.get('image')!;
  const nodes = markdownSchema.spec.nodes.update('image', {
    ...imageSpec,
    attrs: { ...imageSpec.attrs, width: { default: null } },
    parseDOM: [{ tag: 'img', getAttrs: node => pastedImage(node as HTMLElement) }, { tag: 'span[data-studio-gallery-id]', getAttrs: node => pastedImage(node as HTMLElement) }],
    toDOM(node) {
      const id = galleryId(node.attrs.src), alt = String(node.attrs.alt || '');
      return id && attachedImages.has(id)
        ? ['img', { src: imagePath(id), alt, 'data-studio-gallery-id': id, ...(studioImageWidth(node.attrs.width) ? { width: node.attrs.width, 'data-studio-image-width': node.attrs.width, style: `width:${node.attrs.width}px;max-width:100%;height:auto` } : {}) }]
        : ['span', { class: 'letter-missing-image', 'data-studio-gallery-id': id || '' }, `[Image: ${alt || id || 'unavailable'}]`];
    },
  });
  const linkSpec = markdownSchema.spec.marks.get('link')!;
  const marks = markdownSchema.spec.marks.update('link', {
    ...linkSpec,
    parseDOM: [{ tag: 'a[href]', getAttrs(node) { const element = node as HTMLElement, href = safeLink(element.getAttribute('href')); return href ? { href, title: element.getAttribute('title') } : false; } }],
    toDOM(mark) { return ['a', { href: safeLink(mark.attrs.href), title: mark.attrs.title, rel: 'noopener noreferrer nofollow', target: '_blank' }, 0]; },
  }).addBefore('code', 'strike', {
    parseDOM: [{ tag: 's' }, { tag: 'del' }, { tag: 'strike' }, { style: 'text-decoration', getAttrs: value => /line-through/.test(String(value)) ? null : false }],
    toDOM() { return ['s', 0]; },
  });
  const schema = new Schema({ nodes, marks });
  const tokenizer = MarkdownIt('commonmark', { html: false, linkify: false, maxNesting: 64 }).enable('strikethrough');
  tokenizer.validateLink = value => Boolean(galleryId(value) || safeLink(value));
  const parser = new MarkdownParser(schema, tokenizer, {
    ...defaultMarkdownParser.tokens, s: { mark: 'strike' },
    image: { node: 'image', getAttrs(token) { const reference = parseStudioImageReference(token.attrGet('src')); return { src: reference ? `gallery:${reference.id}` : token.attrGet('src'), width: reference?.width || null, title: token.attrGet('title') || null, alt: token.children?.[0]?.content || null }; } },
  });
  const serializer = new MarkdownSerializer({
    ...defaultMarkdownSerializer.nodes,
    image(state, node, parent, index) {
      const reference = formatStudioImageReference(galleryId(node.attrs.src), node.attrs.width);
      defaultMarkdownSerializer.nodes.image(state, node.type.create({ ...node.attrs, src: reference || node.attrs.src }), parent, index);
    },
    ordered_list(state, node, parent, index) {
      // CommonMark only lets an ordered list beginning at 1 interrupt a
      // paragraph. Preserve imported nested lists with another start value.
      if (node.attrs.order !== 1 && parent.type === schema.nodes.list_item && index > 0 && parent.child(index - 1).type === schema.nodes.paragraph) (state as unknown as { flushClose(size: number): void }).flushClose(2);
      defaultMarkdownSerializer.nodes.ordered_list(state, node, parent, index);
    },
  }, {
    ...defaultMarkdownSerializer.marks,
    strike: { open: '~~', close: '~~', mixable: true, expelEnclosingWhitespace: true },
  }, { escapeExtraCharacters: /~/g });

  function parse(markdown: unknown): PMNode {
    const doc = parser.parse(String(markdown ?? '').slice(0, 1024 * 1024));
    function clean(node: PMNode): PMNode {
      if (node.type === schema.nodes.image && !galleryId(node.attrs.src)) return schema.text(`[Image: ${node.attrs.alt || 'external image'}]`);
      const safeMarks = node.marks.flatMap((mark: Mark) => {
        if (mark.type !== schema.marks.link) return [mark];
        const href = safeLink(mark.attrs.href);
        return href ? [schema.marks.link.create({ ...mark.attrs, href })] : [];
      });
      if (node.isText) return node.mark(safeMarks);
      const children: PMNode[] = []; node.forEach(child => children.push(clean(child)));
      return node.copy(Fragment.fromArray(children)).mark(safeMarks);
    }
    return clean(doc);
  }

  function markRule(expression: RegExp, type: MarkType) {
    return new InputRule(expression, (state, match, start, end) => {
      const prefix = match[1] || '', text = match[2];
      const from = start + prefix.length, to = from + text.length;
      return state.tr.insertText(prefix + text, start, end).addMark(from, to, type.create()).removeStoredMark(type);
    }, { inCodeMark: false });
  }
  const rules = [
    textblockTypeInputRule(/^(#{1,3})\s$/, schema.nodes.heading, match => ({ level: match[1].length })),
    textblockTypeInputRule(/^```([\w+-]*)\s$/, schema.nodes.code_block, match => ({ params: match[1] })),
    wrappingInputRule(/^\s*>\s$/, schema.nodes.blockquote),
    wrappingInputRule(/^\s*([-+*])\s$/, schema.nodes.bullet_list, { tight: true }),
    wrappingInputRule(/^(\d+)\.\s$/, schema.nodes.ordered_list, match => ({ order: Number(match[1]), tight: true }), (match, node) => node.childCount + node.attrs.order === Number(match[1])),
    markRule(/(^|[\s(])\*\*([^*\n]+)\*\*$/, schema.marks.strong),
    markRule(/(^|[\s(])__([^_\n]+)__$/, schema.marks.strong),
    markRule(/(^|[\s(])\*([^*\n]+)\*$/, schema.marks.em),
    markRule(/(^|[\s(])_([^_\n]+)_$/, schema.marks.em),
    markRule(/(^|[\s(])~~([^~\n]+)~~$/, schema.marks.strike),
    markRule(/(^|[\s(])`([^`\n]+)`$/, schema.marks.code),
  ];
  const insertBreak: Command = (state, dispatch) => {
    if (dispatch) dispatch(state.tr.replaceSelectionWith(schema.nodes.hard_break.create()).scrollIntoView());
    return true;
  };
  const plugins = [
    inputRules({ rules }),
    keymap({
      'Mod-z': undo, 'Shift-Mod-z': redo, 'Mod-y': redo,
      'Mod-b': toggleMark(schema.marks.strong), 'Mod-i': toggleMark(schema.marks.em),
      'Mod-Shift-x': toggleMark(schema.marks.strike), 'Mod-`': toggleMark(schema.marks.code),
      'Mod-Alt-1': setBlockType(schema.nodes.heading, { level: 1 }),
      'Mod-Alt-2': setBlockType(schema.nodes.heading, { level: 2 }),
      'Mod-Alt-3': setBlockType(schema.nodes.heading, { level: 3 }),
      'Mod-Alt-0': setBlockType(schema.nodes.paragraph),
      Enter: chainCommands(splitListItem(schema.nodes.list_item), baseKeymap.Enter),
      'Shift-Enter': chainCommands(exitCode, insertBreak),
      'Mod-Enter': chainCommands(exitCode, insertBreak),
      Backspace: chainCommands(undoInputRule, baseKeymap.Backspace),
      Tab: sinkListItem(schema.nodes.list_item), 'Shift-Tab': liftListItem(schema.nodes.list_item),
    }),
    keymap(baseKeymap),
    history(),
  ];

  function nearestNode(type: NodeType, state: EditorState = view.state) {
    const { $from } = state.selection;
    for (let depth = $from.depth; depth > 0; depth--) if ($from.node(depth).type === type) return { node: $from.node(depth), pos: $from.before(depth), depth };
    return null;
  }
  function activeCommands(state: EditorState) {
    const active: string[] = [], { from, to, empty, $from } = state.selection;
    for (const [action, name] of [['bold', 'strong'], ['italic', 'em'], ['strike', 'strike'], ['inline-code', 'code'], ['link', 'link']]) {
      const type = schema.marks[name];
      if (empty ? type.isInSet(state.storedMarks || $from.marks()) : state.doc.rangeHasMark(from, to, type)) active.push(action);
    }
    if ($from.parent.type === schema.nodes.heading) active.push(`h${$from.parent.attrs.level}`);
    if ($from.parent.type === schema.nodes.code_block) active.push('code-block');
    for (const [action, name] of [['quote', 'blockquote'], ['bullet-list', 'bullet_list'], ['numbered-list', 'ordered_list']]) if (nearestNode(schema.nodes[name], state)) active.push(action);
    return active;
  }
  function notifySelection() {
    const commands = activeCommands(view.state), next = JSON.stringify(commands);
    if (next !== selectionSignature) { selectionSignature = next; onSelection(commands); }
  }

  interface ImageView extends NodeView { setReadOnly(): void; render(): void }
  function imageNodeView(initialNode: PMNode, editorView: EditorView, getPos: () => number | undefined): ImageView {
    let node = initialNode, selected = false, disposed = false;
    let drag: { pointerId: number; x: number; y: number; zoom: number; startWidth: number; width: number; moved: boolean; ratio: number } | null = null;
    const document = host.ownerDocument;
    const make = <K extends keyof HTMLElementTagNameMap>(tag: K, className = '') => { const element = document.createElement(tag); if (className) element.className = className; return element; };
    const dom = make('span', 'letter-image'), frame = make('span', 'letter-image-frame'), image = make('img'), missing = make('span', 'letter-missing-image');
    const controls = make('span', 'letter-image-controls'), widthLabel = make('label', 'letter-image-width-label'), widthInput = make('input', 'letter-image-width-input'), reset = make('button', 'letter-image-reset'), handle = make('button', 'letter-image-resize-handle'), error = make('span', 'letter-image-size-error');
    dom.contentEditable = 'false';
    image.draggable = false; image.loading = 'lazy';
    controls.setAttribute('role', 'group'); controls.setAttribute('aria-label', imageText.width);
    widthLabel.append(document.createTextNode(imageText.width));
    widthInput.type = 'number'; widthInput.min = String(STUDIO_IMAGE_MIN_WIDTH); widthInput.max = String(STUDIO_IMAGE_MAX_WIDTH); widthInput.step = '1'; widthInput.placeholder = imageText.auto; widthInput.setAttribute('aria-label', imageText.width); widthInput.setAttribute('data-studio-image-width', '');
    reset.type = 'button'; reset.textContent = imageText.reset;
    handle.type = 'button'; handle.setAttribute('aria-label', imageText.resize); handle.title = imageText.resize;
    error.setAttribute('role', 'status'); error.hidden = true;
    widthLabel.append(widthInput); controls.append(widthLabel, reset, error); frame.append(handle); dom.append(frame, controls);

    function position() {
      if (disposed || destroyed) return null;
      const value = getPos();
      return typeof value === 'number' && editorView.state.doc.nodeAt(value)?.type === schema.nodes.image ? value : null;
    }
    function selectImage(focus = true) {
      const pos = position(); if (pos === null) return false;
      if (!(editorView.state.selection instanceof NodeSelection) || editorView.state.selection.from !== pos) editorView.dispatch(editorView.state.tr.setSelection(NodeSelection.create(editorView.state.doc, pos)));
      if (focus) editorView.focus();
      return true;
    }
    function showError(invalid: boolean) {
      error.hidden = !invalid; error.textContent = invalid ? imageText.invalid : '';
      widthInput.setAttribute('aria-invalid', String(invalid));
    }
    function displayWidth(width: number | null) {
      if (width === null) { image.removeAttribute('width'); image.style.removeProperty('width'); }
      else { image.width = width; image.style.width = `${width}px`; }
      image.style.maxWidth = '100%'; image.style.height = 'auto';
    }
    function commitWidth(value: string | number | null, focus = false) {
      if (locked || editorView.composing) return false;
      const width = studioImageWidth(value), isReset = value === null || value === '';
      if (width === null && !isReset) { showError(true); return false; }
      const pos = position(); if (pos === null) return false;
      showError(false);
      if (node.attrs.width !== width) {
        const transaction = closeHistory(editorView.state.tr).setNodeMarkup(pos, undefined, { ...node.attrs, width });
        editorView.dispatch(transaction.setSelection(NodeSelection.create(transaction.doc, pos)));
      } else render();
      if (focus) editorView.focus();
      return true;
    }
    function cancelDrag() {
      if (!drag) return;
      const pointerId = drag.pointerId; drag = null;
      document.removeEventListener('pointermove', moveDrag); document.removeEventListener('pointerup', finishDrag); document.removeEventListener('pointercancel', cancelDrag); document.removeEventListener('keydown', cancelOnEscape);
      try { if (handle.hasPointerCapture?.(pointerId)) handle.releasePointerCapture(pointerId); } catch { /* the pointer is already gone */ }
      dom.classList.remove('letter-image-resizing'); displayWidth(studioImageWidth(node.attrs.width));
    }
    function cancelOnEscape(event: KeyboardEvent) { if (event.key === 'Escape') { event.preventDefault(); cancelDrag(); } }
    function moveDrag(event: PointerEvent) {
      if (!drag || event.pointerId !== drag.pointerId) return;
      event.preventDefault();
      // The pointer moves in screen pixels; the width is a page length (large screens zoom the whole page).
      const dx = (event.clientX - drag.x) / drag.zoom, dy = (event.clientY - drag.y) / drag.zoom * drag.ratio;
      if (!drag.moved && Math.abs(dx) < 2 && Math.abs(dy) < 2) return;
      drag.moved = true;
      drag.width = Math.max(STUDIO_IMAGE_MIN_WIDTH, Math.min(STUDIO_IMAGE_MAX_WIDTH, Math.round(drag.startWidth + (Math.abs(dx) >= Math.abs(dy) ? dx : dy))));
      displayWidth(drag.width); widthInput.value = String(drag.width);
    }
    function finishDrag(event: PointerEvent) {
      if (!drag || event.pointerId !== drag.pointerId) return;
      moveDrag(event); const { width, moved } = drag; cancelDrag(); if (moved) commitWidth(width, true); else editorView.focus();
    }
    function startDrag(event: PointerEvent) {
      if (locked || disposed || destroyed || editorView.composing || event.button !== 0 || !attachedImages.has(galleryId(node.attrs.src) ?? '')) return;
      event.preventDefault(); event.stopPropagation(); selectImage(false); showError(false);
      const rectangle = image.getBoundingClientRect(), zoom = image.offsetWidth && rectangle.width ? rectangle.width / image.offsetWidth : 1, startWidth = image.offsetWidth || studioImageWidth(node.attrs.width) || image.naturalWidth || 480;
      drag = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, zoom, startWidth, width: Math.round(startWidth), moved: false, ratio: image.naturalHeight ? image.naturalWidth / image.naturalHeight : rectangle.height ? rectangle.width / rectangle.height : 1 };
      dom.classList.add('letter-image-resizing');
      try { handle.setPointerCapture?.(event.pointerId); } catch { /* capture is a nicety */ }
      document.addEventListener('pointermove', moveDrag); document.addEventListener('pointerup', finishDrag); document.addEventListener('pointercancel', cancelDrag); document.addEventListener('keydown', cancelOnEscape);
    }
    function updateControls() {
      const editable = selected && !locked && attachedImages.has(galleryId(node.attrs.src) ?? '');
      controls.hidden = !editable; handle.hidden = !editable;
      widthInput.disabled = locked; reset.disabled = locked; handle.disabled = locked;
    }
    function render() {
      const id = galleryId(node.attrs.src), alt = String(node.attrs.alt || attachedImages.get(id ?? '')?.name || '');
      const known = id !== null && attachedImages.has(id);
      if (!known) cancelDrag();
      dom.classList.toggle('letter-image-missing', !known); dom.setAttribute('data-studio-gallery-id', id || '');
      if (known) {
        if (image.getAttribute('src') !== imagePath(id)) image.src = imagePath(id);
        image.alt = alt; if (image.parentNode !== frame) frame.insertBefore(image, handle); missing.remove();
      } else {
        image.removeAttribute('src'); image.remove(); missing.textContent = `[Image: ${alt || id || 'unavailable'}]`; if (missing.parentNode !== frame) frame.insertBefore(missing, handle);
      }
      if (!drag) { displayWidth(studioImageWidth(node.attrs.width)); widthInput.value = node.attrs.width === null ? '' : String(node.attrs.width); }
      widthInput.title = node.attrs.width === null ? imageText.auto : `${node.attrs.width}px`;
      updateControls();
    }
    image.addEventListener('click', event => { event.preventDefault(); selectImage(); });
    widthInput.addEventListener('change', () => commitWidth(widthInput.value));
    widthInput.addEventListener('input', () => showError(false));
    widthInput.addEventListener('keydown', event => {
      if (event.key === 'Enter') { event.preventDefault(); commitWidth(widthInput.value, true); }
      if (event.key === 'Escape') { event.preventDefault(); showError(false); render(); editorView.focus(); }
    });
    reset.addEventListener('click', event => { event.preventDefault(); commitWidth(null, true); });
    handle.addEventListener('pointerdown', startDrag);
    const nodeView: ImageView = {
      dom,
      update(next) { if (next.type !== schema.nodes.image) return false; if (!node.eq(next)) { node = next; render(); } return true; },
      selectNode() { selected = true; dom.classList.add('ProseMirror-selectednode'); updateControls(); },
      deselectNode() { selected = false; dom.classList.remove('ProseMirror-selectednode'); cancelDrag(); updateControls(); },
      stopEvent(event) { return controls.contains(event.target as globalThis.Node) || handle.contains(event.target as globalThis.Node); },
      ignoreMutation: () => true,
      destroy() { cancelDrag(); disposed = true; imageViews.delete(nodeView); },
      setReadOnly() { if (locked) cancelDrag(); render(); },
      render,
    };
    imageViews.add(nodeView); render(); return nodeView;
  }

  const view: EditorView = new EditorView(host, {
    state: EditorState.create({ schema, doc: parse(content), plugins }),
    editable: () => !locked,
    attributes: state => ({ class: 'letter-body', role: 'textbox', 'aria-multiline': 'true', 'aria-label': label, 'aria-readonly': String(locked), 'data-placeholder': placeholder, 'data-empty': String(state.doc.childCount === 1 && state.doc.firstChild!.type === schema.nodes.paragraph && state.doc.firstChild!.content.size === 0), spellcheck: 'true' }),
    nodeViews: { image: imageNodeView },
    handleDOMEvents: { click(_view, event) { if ((event.target as Element).closest?.('a')) event.preventDefault(); return false; } },
    dispatchTransaction(transaction: Transaction) {
      if (destroyed) return;
      const applied = view.state.applyTransaction(transaction);
      view.updateState(applied.state);
      if (applied.transactions.some(item => item.docChanged)) onChange(serializer.serialize(view.state.doc));
      notifySelection();
    },
  });

  function linkRange(): { from: number; to: number; mark: Mark | null | undefined } {
    const { from, to, empty, $from } = view.state.selection;
    if (!empty) {
      let mark = schema.marks.link.isInSet($from.marks());
      if (!mark) view.state.doc.nodesBetween(from, to, node => { mark ||= schema.marks.link.isInSet(node.marks); });
      return { from, to, mark };
    }
    const items: { node: PMNode; from: number; to: number }[] = []; $from.parent.forEach((node, offset) => items.push({ node, from: $from.start() + offset, to: $from.start() + offset + node.nodeSize }));
    let index = items.findIndex(item => item.from <= from && item.to > from && schema.marks.link.isInSet(item.node.marks));
    if (index < 0) index = items.findIndex(item => item.to === from && schema.marks.link.isInSet(item.node.marks));
    if (index < 0) return { from, to, mark: null };
    const mark = schema.marks.link.isInSet(items[index].node.marks)!;
    let first = index, last = index;
    while (first > 0 && mark.isInSet(items[first - 1].node.marks)) first--;
    while (last + 1 < items.length && mark.isInSet(items[last + 1].node.marks)) last++;
    return { from: items[first].from, to: items[last].to, mark };
  }
  function run(command: Command) {
    const handled = command(view.state, view.dispatch, view);
    if (handled) { view.focus(); notifySelection(); }
    return handled;
  }
  function toggleList(type: NodeType) {
    const same = nearestNode(type);
    if (same) return run(liftListItem(schema.nodes.list_item));
    const other = nearestNode(type === schema.nodes.bullet_list ? schema.nodes.ordered_list : schema.nodes.bullet_list);
    if (other) { view.dispatch(view.state.tr.setNodeMarkup(other.pos, type, { tight: true, order: 1 }).scrollIntoView()); view.focus(); return true; }
    return run(wrapInList(type, { tight: true, order: 1 }));
  }
  const blockStart = (index: number, doc: PMNode = view.state.doc) => { let pos = 0; for (let i = 0; i < index; i++) pos += doc.child(i).nodeSize; return pos; };

  const api: LetterEditor = {
    dom: view.dom,
    getBlocks() {
      if (destroyed) return [];
      const blocks: EditorBlock[] = [];
      view.state.doc.forEach((node, pos, index) => blocks.push({ index, pos, size: node.nodeSize, type: node.type.name, level: node.attrs.level || null, text: node.textContent, dom: view.nodeDOM(pos) }));
      return blocks;
    },
    getSelection() {
      if (destroyed) return null;
      const { from, to, empty, $from } = view.state.selection;
      return { from, to, empty, blockIndex: $from.index(0), composing: view.composing, readOnly: locked };
    },
    selectBlock(index) {
      if (destroyed || view.composing || !Number.isInteger(index) || index < 0 || index >= view.state.doc.childCount) return false;
      const pos = blockStart(index), node = view.state.doc.child(index);
      const selection = node.isAtom ? NodeSelection.create(view.state.doc, pos) : TextSelection.near(view.state.doc.resolve(pos + 1));
      view.dispatch(view.state.tr.setSelection(selection).scrollIntoView()); view.focus(); return true;
    },
    insertBlock(kind, { afterIndex } = {}) {
      if (destroyed || locked || view.composing) return false;
      const paragraph = () => schema.nodes.paragraph.create(), heading = /^h([123])$/.exec(kind);
      const node = heading ? schema.nodes.heading.create({ level: Number(heading[1]) })
        : kind === 'paragraph' ? paragraph()
        : kind === 'quote' ? schema.nodes.blockquote.create(null, paragraph())
        : kind === 'bullet-list' || kind === 'numbered-list' ? schema.nodes[kind === 'bullet-list' ? 'bullet_list' : 'ordered_list'].create(null, schema.nodes.list_item.create(null, paragraph()))
        : kind === 'code-block' ? schema.nodes.code_block.create()
        : kind === 'horizontal-rule' ? schema.nodes.horizontal_rule.create() : null;
      if (!node) return false;
      const index = afterIndex === undefined ? view.state.selection.$from.index(0) : afterIndex;
      if (!Number.isInteger(index) || index < 0 || index >= view.state.doc.childCount) return false;
      const pos = blockStart(index + 1), current = view.state.doc.child(index), replaceEmpty = current.type === schema.nodes.paragraph && !current.content.size;
      const start = replaceEmpty ? pos - current.nodeSize : pos, tr = closeHistory(view.state.tr).replaceWith(start, pos, node);
      tr.setSelection(node.isAtom ? NodeSelection.create(tr.doc, start) : TextSelection.near(tr.doc.resolve(Math.min(start + 1, tr.doc.content.size))));
      view.dispatch(tr.scrollIntoView()); view.focus(); return true;
    },
    moveBlock(index, targetIndex) {
      const count = view.state.doc.childCount;
      if (destroyed || locked || view.composing || !Number.isInteger(index) || !Number.isInteger(targetIndex) || index < 0 || targetIndex < 0 || index >= count || targetIndex >= count || index === targetIndex) return false;
      const items: PMNode[] = []; view.state.doc.forEach(node => items.push(node));
      const [moved] = items.splice(index, 1); items.splice(targetIndex, 0, moved);
      const tr = closeHistory(view.state.tr).replaceWith(0, view.state.doc.content.size, Fragment.fromArray(items));
      let pos = 0; for (let i = 0; i < targetIndex; i++) pos += items[i].nodeSize;
      tr.setSelection(moved.isAtom ? NodeSelection.create(tr.doc, pos) : TextSelection.near(tr.doc.resolve(pos + 1))); view.dispatch(tr.scrollIntoView()); view.focus(); return true;
    },
    getMarkdown: () => serializer.serialize(view.state.doc),
    setContent(markdown) {
      if (destroyed || view.composing) return false;
      const doc = parse(markdown);
      if (doc.eq(view.state.doc)) return true;
      view.updateState(EditorState.create({ schema, doc, plugins }));
      notifySelection(); return true;
    },
    replaceContent(markdown) {
      if (destroyed || locked || view.composing) return false;
      const doc = parse(markdown);
      if (doc.eq(view.state.doc)) return true;
      const transaction = closeHistory(view.state.tr).replaceWith(0, view.state.doc.content.size, doc.content);
      transaction.setSelection(TextSelection.atStart(transaction.doc));
      view.dispatch(transaction.scrollIntoView()); view.focus(); return true;
    },
    setImages(next) { if (!destroyed && updateImages(next)) for (const image of imageViews) image.render(); },
    setReadOnly(value) { if (!destroyed) { const changed = locked !== Boolean(value); locked = Boolean(value); view.setProps({ editable: () => !locked }); if (changed) for (const image of imageViews) image.setReadOnly(); } },
    focus() { if (!destroyed) view.focus(); },
    focusEnd() { if (destroyed) return; view.dispatch(view.state.tr.setSelection(Selection.atEnd(view.state.doc)).scrollIntoView()); view.focus(); },
    getLink() { return destroyed ? '' : linkRange().mark?.attrs.href || ''; },
    format(action, options = {}) {
      if (destroyed || locked || view.composing) return false;
      const mark = ({ bold: 'strong', italic: 'em', strike: 'strike', 'inline-code': 'code' } as Record<string, string>)[action];
      if (mark) return run(toggleMark(schema.marks[mark]));
      if (/^h[123]$/.test(action)) { const level = Number(action.slice(1)), parent = view.state.selection.$from.parent; return run(setBlockType(parent.type === schema.nodes.heading && parent.attrs.level === level ? schema.nodes.paragraph : schema.nodes.heading, { level })); }
      switch (action) {
        case 'paragraph': return run(setBlockType(schema.nodes.paragraph));
        case 'bullet-list': return toggleList(schema.nodes.bullet_list);
        case 'numbered-list': return toggleList(schema.nodes.ordered_list);
        case 'quote': return run(nearestNode(schema.nodes.blockquote) ? lift : wrapIn(schema.nodes.blockquote));
        case 'code-block': return run(setBlockType(view.state.selection.$from.parent.type === schema.nodes.code_block ? schema.nodes.paragraph : schema.nodes.code_block));
        case 'horizontal-rule': {
          view.dispatch(closeHistory(view.state.tr).replaceSelectionWith(schema.nodes.horizontal_rule.create()).scrollIntoView());
          createParagraphNear(view.state, view.dispatch); view.focus(); return true;
        }
        case 'link': {
          const href = safeLink(options.url); if (!href) return false;
          const range = linkRange(), tr = closeHistory(view.state.tr), link = schema.marks.link.create({ href });
          if (range.from === range.to) {
            const text = String(options.label || href);
            tr.insertText(text, range.from, range.to).addMark(range.from, range.from + text.length, link).setSelection(TextSelection.create(tr.doc, range.from, range.from + text.length));
          } else tr.addMark(range.from, range.to, link);
          view.dispatch(tr.scrollIntoView()); view.focus(); return true;
        }
        case 'unlink': {
          const range = linkRange(); if (!range.mark) return false;
          view.dispatch(closeHistory(view.state.tr).removeMark(range.from, range.to, schema.marks.link).removeStoredMark(schema.marks.link).scrollIntoView()); view.focus(); return true;
        }
        case 'undo': return run(undo);
        case 'redo': return run(redo);
        default: return false;
      }
    },
    insertImage(id, alt = '') {
      if (destroyed || locked || view.composing || !attachedImages.has(String(id))) return false;
      const image = schema.nodes.image.create({ src: `gallery:${id}`, alt: String(alt || attachedImages.get(String(id))?.name || ''), title: null });
      if (view.state.selection.$from.parent.type === schema.nodes.code_block) return false;
      const transaction = closeHistory(view.state.tr).replaceSelectionWith(image, false);
      const pos = transaction.selection.from - image.nodeSize;
      if (pos >= 0 && transaction.doc.nodeAt(pos)?.type === schema.nodes.image) transaction.setSelection(NodeSelection.create(transaction.doc, pos));
      view.dispatch(transaction.scrollIntoView()); view.focus(); return true;
    },
    isComposing: () => view.composing,
    destroy() { if (!destroyed) { destroyed = true; view.destroy(); imageViews.clear(); } },
  };
  notifySelection();
  return api;
}
