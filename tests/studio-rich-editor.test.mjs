import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { JSDOM } from 'jsdom';

const environment = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost:5123', pretendToBeVisual: true });
const { window } = environment;
for (const key of ['window', 'document', 'navigator', 'MutationObserver', 'HTMLElement', 'Node', 'getComputedStyle']) {
  Object.defineProperty(globalThis, key, { configurable: true, value: key === 'getComputedStyle' ? window.getComputedStyle.bind(window) : window[key] });
}
const rectangle = { left: 0, right: 100, top: 0, bottom: 20, width: 100, height: 20 };
window.Range.prototype.getClientRects = () => [rectangle];
window.Range.prototype.getBoundingClientRect = () => rectangle;
window.HTMLElement.prototype.getClientRects = () => [rectangle];
window.HTMLElement.prototype.getBoundingClientRect = () => rectangle;
window.scrollBy = () => {};
const { createStudioArticleEditor } = await import('../src/studio-rich-editor.js');

function setup(t, options = {}) {
  const host = document.createElement('section'); document.body.append(host);
  const changes = [], selections = [];
  const editor = createStudioArticleEditor(host, { onChange: value => changes.push(value), onSelection: value => selections.push(value), ...options });
  t.after(() => { editor.destroy(); host.remove(); });
  return { editor, host, changes, selections };
}
async function select(editor, text, from = 0, to = text.length) {
  editor.focus();
  const walker = document.createTreeWalker(editor.dom, window.NodeFilter.SHOW_TEXT);
  let node; while ((node = walker.nextNode()) && !node.textContent.includes(text)) {}
  assert.ok(node, `Editor text not found: ${text}`);
  const offset = node.textContent.indexOf(text), range = document.createRange();
  range.setStart(node, offset + from); range.setEnd(node, offset + to);
  const selection = window.getSelection(); selection.removeAllRanges(); selection.addRange(range);
  document.dispatchEvent(new window.Event('selectionchange'));
  await delay(25);
}
function paste(editor, html, text = '') {
  const event = new window.Event('paste', { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'clipboardData', { value: { getData: type => type === 'text/html' ? html : type === 'text/plain' ? text : '', files: [] } });
  editor.dom.dispatchEvent(event);
  return event;
}
async function typeText(editor, text, composing = false) {
  editor.focus();
  for (const character of text) {
    const selection = window.getSelection(), range = selection.getRangeAt(0);
    range.deleteContents();
    const node = document.createTextNode(character); range.insertNode(node); range.setStartAfter(node); range.collapse(true);
    selection.removeAllRanges(); selection.addRange(range);
    editor.dom.dispatchEvent(new window.InputEvent('input', { bubbles: true, inputType: 'insertText', data: character, isComposing: composing }));
    await delay(10);
  }
}
function pointer(target, type, x, y = 0) {
  const event = new window.MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 });
  Object.defineProperty(event, 'pointerId', { value: 1 }); target.dispatchEvent(event);
}
function changeWidth(editor, value) {
  const input = editor.dom.querySelector('.studio-rich-image.ProseMirror-selectednode .studio-image-width-input');
  assert.ok(input, 'Select an image before changing its width'); input.value = String(value); input.dispatchEvent(new window.Event('change', { bubbles: true })); return input;
}

test('existing Markdown opens as a rendered editable document and canonical storage stays Markdown', t => {
  const { editor, changes } = setup(t, { content: '# Guide\n\nHello **bold** and *italic*, ~~old~~ and `code`.\n\n> Quote\n\n- One\n- Two', label: 'Article body', placeholder: 'Write here' });
  assert.equal(editor.dom.querySelector('h1').textContent, 'Guide');
  assert.equal(editor.dom.querySelector('strong').textContent, 'bold');
  assert.equal(editor.dom.querySelector('em').textContent, 'italic');
  assert.equal(editor.dom.querySelector('s').textContent, 'old');
  assert.equal(editor.dom.querySelector('code').textContent, 'code');
  assert.equal(editor.dom.querySelectorAll('li').length, 2);
  assert.equal(editor.dom.getAttribute('role'), 'textbox');
  assert.equal(editor.dom.getAttribute('contenteditable'), 'true');
  assert.ok(editor.getMarkdown().includes('**bold**'));
  assert.equal(changes.length, 0, 'Opening a document does not autosave a normalization');
});

test('nested numbered lists starting above one survive canonical Markdown round trips', t => {
  const { editor } = setup(t, { content: '* Outer\n\n  3. Third\n  4. Fourth' });
  assert.equal(editor.dom.querySelector('ul li ol')?.getAttribute('start'), '3');
  const markdown = editor.getMarkdown();
  editor.setContent(markdown);
  assert.equal(editor.dom.querySelector('ul li ol')?.getAttribute('start'), '3');
  assert.equal(editor.dom.querySelectorAll('ul li ol li').length, 2);
});

test('formatting uses the real DOM selection and undo/redo retains document history', async t => {
  const { editor, changes, selections } = setup(t, { content: 'Hello world' });
  await select(editor, 'Hello world', 6, 11);
  assert.equal(editor.format('bold'), true);
  assert.equal(editor.dom.querySelector('strong').textContent, 'world');
  assert.equal(editor.getMarkdown(), 'Hello **world**');
  assert.equal(changes.at(-1), 'Hello **world**');
  assert.ok(selections.at(-1).includes('bold'));
  assert.equal(editor.format('undo'), true);
  assert.equal(editor.getMarkdown(), 'Hello world');
  assert.equal(editor.format('redo'), true);
  assert.equal(editor.getMarkdown(), 'Hello **world**');
});

test('moving the same editor DOM between hosts preserves selection and undo state', async t => {
  const { editor } = setup(t, { content: 'Move this selection' });
  await select(editor, 'Move this selection', 5, 9);
  editor.format('bold');
  const moved = document.createElement('section'); document.body.append(moved); t.after(() => moved.remove());
  moved.append(editor.dom);
  editor.focus();
  assert.equal(editor.format('italic'), true);
  assert.equal(editor.dom.querySelector('strong em, em strong').textContent, 'this');
  assert.equal(editor.format('undo'), true);
  assert.equal(editor.dom.textContent, 'Move this selection');
});

test('same content updates retain the DOM and history, while external replacement emits no save', async t => {
  const { editor, changes } = setup(t, { content: 'Keep selection' });
  await select(editor, 'Keep selection', 0, 4);
  editor.format('bold');
  const paragraph = editor.dom.querySelector('p'), calls = changes.length;
  assert.equal(editor.setContent(editor.getMarkdown()), true);
  assert.equal(editor.dom.querySelector('p'), paragraph);
  assert.equal(changes.length, calls);
  assert.equal(editor.format('undo'), true);
  assert.equal(editor.getMarkdown(), 'Keep selection');
  const beforeReplacement = changes.length;
  editor.setContent('## Replaced externally');
  assert.equal(editor.dom.querySelector('h2').textContent, 'Replaced externally');
  assert.equal(changes.length, beforeReplacement);
});

test('local content replacement saves once and undo restores the prior body and its history', async t => {
  const { editor, changes } = setup(t, { content: 'Existing body' });
  await select(editor, 'Existing body', 0, 8);
  editor.format('bold');
  const priorBody = editor.getMarkdown(), calls = changes.length;
  assert.equal(editor.replaceContent('## Template\n\nWrite **details** here.\n\n- First\n- Second'), true);
  const replacement = editor.getMarkdown();
  assert.equal(editor.dom.querySelector('h2').textContent, 'Template');
  assert.equal(editor.dom.querySelector('strong').textContent, 'details');
  assert.equal(editor.dom.querySelectorAll('li').length, 2);
  assert.equal(changes.length, calls + 1);
  assert.equal(changes.at(-1), replacement);
  assert.equal(window.getSelection().anchorNode, editor.dom.querySelector('h2').firstChild);
  assert.equal(window.getSelection().anchorOffset, 0);
  assert.equal(window.getSelection().isCollapsed, true);
  assert.equal(editor.format('undo'), true);
  assert.equal(editor.getMarkdown(), priorBody);
  assert.equal(changes.at(-1), priorBody);
  assert.equal(editor.format('undo'), true);
  assert.equal(editor.getMarkdown(), 'Existing body', 'The earlier edit remains a separate undo step');
  assert.equal(editor.format('redo'), true);
  assert.equal(editor.getMarkdown(), priorBody);
  assert.equal(editor.format('redo'), true);
  assert.equal(editor.getMarkdown(), replacement);
  assert.equal(changes.at(-1), replacement);
});

test('equivalent local content replacement preserves DOM, callbacks and redo history', async t => {
  const { editor, changes } = setup(t, { content: 'Keep this body' });
  await select(editor, 'Keep this body');
  editor.format('bold');
  editor.format('undo');
  const paragraph = editor.dom.querySelector('p'), calls = changes.length;
  assert.equal(editor.replaceContent('Keep this body\n\n'), true);
  assert.equal(editor.dom.querySelector('p'), paragraph);
  assert.equal(changes.length, calls);
  assert.equal(editor.format('redo'), true);
  assert.equal(editor.getMarkdown(), '**Keep this body**');
});

test('local content replacement rejects read-only, composing and destroyed editors without saving', t => {
  const { editor, changes } = setup(t, { content: '한글 입력', readOnly: true });
  assert.equal(editor.replaceContent('Locked replacement'), false);
  assert.equal(editor.getMarkdown(), '한글 입력');
  editor.setReadOnly(false);
  editor.dom.dispatchEvent(new window.CompositionEvent('compositionstart', { bubbles: true, data: '한' }));
  assert.equal(editor.replaceContent('Composing replacement'), false);
  assert.equal(editor.getMarkdown(), '한글 입력');
  editor.dom.dispatchEvent(new window.CompositionEvent('compositionend', { bubbles: true, data: '한' }));
  editor.destroy();
  assert.equal(editor.replaceContent('Destroyed replacement'), false);
  assert.equal(editor.getMarkdown(), '한글 입력');
  assert.equal(changes.length, 0);
});

test('links are applied to selected text, changed at a caret, and unlinked without text loss', async t => {
  const { editor } = setup(t, { content: 'Open guide now' });
  await select(editor, 'Open guide now', 5, 10);
  assert.equal(editor.format('link', { url: 'https://example.com/guide' }), true);
  assert.equal(editor.dom.querySelector('a').textContent, 'guide');
  await select(editor, 'guide', 2, 2);
  assert.equal(editor.getLink(), 'https://example.com/guide');
  assert.equal(editor.format('link', { url: 'https://example.com/new' }), true);
  assert.equal(editor.dom.querySelector('a').getAttribute('href'), 'https://example.com/new');
  assert.equal(editor.format('unlink'), true);
  assert.equal(editor.getMarkdown(), 'Open guide now');
  assert.equal(editor.format('link', { url: 'javascript:alert(1)' }), false);
});

test('attached images use only local display URLs and preserve Gallery IDs through serialization', t => {
  const { editor, changes } = setup(t, { content: 'Before', images: [{ galleryId: 'image_one', name: 'One' }] });
  assert.equal(editor.insertImage('image_one', 'Example'), true);
  assert.equal(editor.dom.querySelector('img').getAttribute('src'), '/api/gallery/images/image_one/file');
  assert.ok(editor.getMarkdown().includes('![Example](gallery:image_one)'));
  assert.equal(editor.insertImage('not_attached'), false);
  const displayedImage = editor.dom.querySelector('img[src]');
  editor.setImages([{ galleryId: 'image_one', name: 'One' }]);
  assert.equal(editor.dom.querySelector('img[src]'), displayedImage, 'An autosave redraw does not reload unchanged image nodes');
  const markdown = editor.getMarkdown(), saves = changes.length;
  editor.setImages([]);
  assert.equal(editor.dom.querySelector('img'), null);
  assert.ok(editor.dom.querySelector('.studio-rich-image-missing'));
  assert.equal(editor.getMarkdown(), markdown);
  editor.setImages([{ galleryId: 'image_one' }]);
  assert.equal(editor.dom.querySelectorAll('img').length, 1);
  assert.equal(changes.length, saves, 'Attachment display changes do not edit article text');
});

test('pasted external images and unsafe links cannot enter the editor while safe formatting is retained', t => {
  const { editor } = setup(t);
  editor.focus();
  const event = paste(editor, '<p><strong>Safe</strong> <a href="javascript:alert(1)">bad</a> <a href="https://example.com/">good</a><img src="https://evil.example/track.png"><img src="data:image/png;base64,AAAA"></p>');
  assert.equal(event.defaultPrevented, true);
  assert.equal(editor.dom.querySelectorAll('img').length, 0);
  assert.equal(editor.dom.querySelector('strong').textContent, 'Safe');
  assert.equal(editor.dom.querySelectorAll('a').length, 1);
  assert.equal(editor.dom.querySelector('a').getAttribute('href'), 'https://example.com/');
  assert.doesNotMatch(editor.getMarkdown(), /evil\.example|javascript:|data:image/);
});

test('external images in imported Markdown remain inert and missing Gallery images retain their IDs', t => {
  const { editor } = setup(t, { content: '![remote](https://evil.example/image.png)\n\n![missing](gallery:missing_one)\n\n<script>alert(1)</script>' });
  assert.equal(editor.dom.querySelector('img[src]'), null);
  assert.equal(editor.dom.querySelector('script'), null);
  assert.ok(editor.dom.textContent.includes('[Image: remote]'));
  assert.ok(editor.getMarkdown().includes('(gallery:missing_one)'));
});

test('block formatting, lists and divider commands edit rendered nodes', async t => {
  const { editor } = setup(t, { content: 'A section' });
  await select(editor, 'A section');
  assert.equal(editor.format('h2'), true);
  assert.equal(editor.dom.querySelector('h2').textContent, 'A section');
  assert.equal(editor.format('h2'), true);
  assert.equal(editor.dom.querySelector('p').textContent, 'A section');
  assert.equal(editor.format('bullet-list'), true);
  assert.equal(editor.dom.querySelector('ul li').textContent, 'A section');
  assert.equal(editor.format('numbered-list'), true);
  assert.equal(editor.dom.querySelector('ol li').textContent, 'A section');
  assert.equal(editor.format('numbered-list'), true);
  assert.equal(editor.dom.querySelector('ol'), null);
  assert.equal(editor.format('quote'), true);
  assert.ok(editor.dom.querySelector('blockquote'));
  assert.equal(editor.format('quote'), true);
  assert.equal(editor.format('code-block'), true);
  assert.equal(editor.dom.querySelector('pre code').textContent, 'A section');
  assert.equal(editor.format('code-block'), true);
  await select(editor, 'A section', 9, 9);
  assert.equal(editor.format('horizontal-rule'), true);
  assert.ok(editor.dom.querySelector('hr'));
  assert.equal(editor.dom.lastElementChild.tagName, 'P', 'A typing paragraph follows the inserted divider');
});

test('read-only state and composition guard prevent toolbar or external content replacement', t => {
  const { editor, changes } = setup(t, { content: '한글 입력', readOnly: true });
  assert.equal(editor.dom.getAttribute('contenteditable'), 'false');
  assert.equal(editor.format('bold'), false);
  editor.setReadOnly(false);
  assert.equal(editor.dom.getAttribute('contenteditable'), 'true');
  editor.dom.dispatchEvent(new window.CompositionEvent('compositionstart', { bubbles: true, data: '한' }));
  assert.equal(editor.setContent('Do not replace composing text'), false);
  assert.equal(editor.format('h1'), false);
  assert.equal(editor.getMarkdown(), '한글 입력');
  editor.dom.dispatchEvent(new window.CompositionEvent('compositionend', { bubbles: true, data: '한' }));
  assert.equal(changes.length, 0);
});

test('typing Markdown shortcuts produces rendered headings and marks with saved content callbacks', async t => {
  const { editor, changes } = setup(t);
  await typeText(editor, '## ');
  assert.ok(editor.dom.querySelector('h2'));
  await typeText(editor, 'Heading');
  assert.equal(editor.getMarkdown(), '## Heading');
  assert.equal(changes.at(-1), '## Heading');
  editor.setContent('');
  await typeText(editor, '**bold**');
  assert.equal(editor.dom.querySelector('strong')?.textContent, 'bold');
  assert.equal(editor.getMarkdown(), '**bold**');
});

test('Korean composition text survives a host move and remains undoable', async t => {
  const { editor, changes } = setup(t, { content: 'Start ' });
  await select(editor, 'Start', 5, 5);
  editor.dom.dispatchEvent(new window.CompositionEvent('compositionstart', { bubbles: true, data: '한' }));
  await typeText(editor, '한글', true);
  const nextHost = document.createElement('section'); document.body.append(nextHost); nextHost.append(editor.dom); t.after(() => nextHost.remove());
  editor.dom.dispatchEvent(new window.CompositionEvent('compositionend', { bubbles: true, data: '한글' }));
  await delay(60);
  assert.ok(editor.getMarkdown().includes('한글'));
  assert.ok(changes.at(-1).includes('한글'));
  assert.equal(editor.format('undo'), true);
  assert.equal(editor.dom.textContent.includes('한글'), false);
});

test('new body images are selected and numeric resizing preserves the image DOM, Markdown and undo', t => {
  const { editor, changes } = setup(t, { images: [{ galleryId: 'image_one', name: 'Example' }], imageLabels: { width: '너비 (px)', reset: '초기화', auto: '자동' } });
  editor.insertImage('image_one');
  const image = editor.dom.querySelector('img[src]'), controls = editor.dom.querySelector('.studio-image-controls');
  assert.ok(editor.dom.querySelector('.studio-rich-image').classList.contains('ProseMirror-selectednode'));
  assert.equal(controls.hidden, false);
  const input = changeWidth(editor, 480);
  assert.equal(input.getAttribute('aria-label'), '너비 (px)');
  assert.equal(image.width, 480);
  assert.equal(image.style.height, 'auto');
  assert.equal(editor.dom.querySelector('img[src]'), image);
  assert.ok(editor.getMarkdown().includes('(gallery:image_one#width=480)'));
  assert.equal(changes.at(-1), editor.getMarkdown());
  assert.equal(editor.format('undo'), true);
  assert.ok(editor.getMarkdown().includes('(gallery:image_one)'));
  assert.equal(editor.dom.querySelector('img[src]').hasAttribute('width'), false);
  assert.equal(editor.format('redo'), true);
  assert.ok(editor.getMarkdown().includes('#width=480'));
  editor.dom.querySelector('.studio-image-reset').click();
  assert.ok(!editor.getMarkdown().includes('#width='));
});

test('existing repeated body images preserve independent widths when clicked, changed and reopened', t => {
  const { editor } = setup(t, { content: '![Small](gallery:image_one#width=240)\n\n![Large](gallery:image_one#width=720)', images: [{ galleryId: 'image_one' }] });
  assert.deepEqual(Array.from(editor.dom.querySelectorAll('img[src]'), image => image.width), [240, 720]);
  editor.dom.querySelectorAll('img[src]')[1].click();
  changeWidth(editor, 600);
  const markdown = editor.getMarkdown();
  assert.ok(markdown.includes('![Small](gallery:image_one#width=240)'));
  assert.ok(markdown.includes('![Large](gallery:image_one#width=600)'));
  editor.setContent(''); editor.setContent(markdown);
  assert.deepEqual(Array.from(editor.dom.querySelectorAll('img[src]'), image => image.width), [240, 600]);
});

test('invalid widths do not edit content and read-only images expose no resizing controls', t => {
  const { editor, changes } = setup(t, { content: '![Image](gallery:image_one#width=480)', images: [{ galleryId: 'image_one' }] });
  editor.dom.querySelector('img[src]').click();
  for (const width of ['-1', '31', '4097', '1.5', '1e3']) {
    const input = changeWidth(editor, width);
    assert.equal(input.getAttribute('aria-invalid'), 'true');
    assert.ok(editor.getMarkdown().includes('#width=480'));
  }
  assert.equal(changes.length, 0);
  editor.setReadOnly(true);
  assert.equal(editor.dom.querySelector('.studio-image-controls').hidden, true);
  assert.equal(editor.dom.querySelector('.studio-image-resize-handle').hidden, true);
  assert.equal(editor.dom.querySelector('.studio-image-width-input').disabled, true);
  changeWidth(editor, 640);
  assert.equal(changes.length, 0);
  assert.ok(editor.getMarkdown().includes('#width=480'));
});

test('corner drag previews proportional width and records one undoable change on release', t => {
  const { editor, changes } = setup(t, { content: '![Image](gallery:image_one#width=480)', images: [{ galleryId: 'image_one' }] });
  const image = editor.dom.querySelector('img[src]'); image.click();
  image.getBoundingClientRect = () => ({ ...rectangle, width: 480, height: 240 });
  const handle = editor.dom.querySelector('.studio-image-resize-handle');
  pointer(handle, 'pointerdown', 480, 240);
  pointer(document, 'pointermove', 600, 300);
  assert.equal(image.width, 600);
  assert.ok(editor.getMarkdown().includes('#width=480'));
  assert.equal(changes.length, 0);
  pointer(document, 'pointerup', 600, 300);
  assert.ok(editor.getMarkdown().includes('#width=600'));
  assert.equal(changes.length, 1);
  assert.equal(editor.format('undo'), true);
  assert.ok(editor.getMarkdown().includes('#width=480'));
  assert.equal(editor.dom.querySelector('img[src]'), image);
});

test('cancelled or disabled drag restores the saved image size without editing the document', t => {
  const { editor, changes } = setup(t, { content: '![Image](gallery:image_one#width=480)', images: [{ galleryId: 'image_one' }] });
  const image = editor.dom.querySelector('img[src]'); image.click();
  image.getBoundingClientRect = () => ({ ...rectangle, width: 480, height: 240 });
  const handle = editor.dom.querySelector('.studio-image-resize-handle');
  pointer(handle, 'pointerdown', 480, 240); pointer(document, 'pointerup', 480, 240);
  assert.equal(changes.length, 0, 'Clicking the corner without dragging preserves the original width');
  pointer(handle, 'pointerdown', 480, 240); pointer(document, 'pointermove', 600, 300); pointer(document, 'pointercancel', 600, 300);
  assert.equal(image.width, 480);
  pointer(handle, 'pointerdown', 480, 240); pointer(document, 'pointermove', 700, 350); editor.setReadOnly(true); pointer(document, 'pointerup', 700, 350);
  assert.equal(image.width, 480);
  assert.equal(changes.length, 0);
});

test('pasted attached images retain safe numeric widths while invalid dimensions are discarded', t => {
  const { editor } = setup(t, { images: [{ galleryId: 'image_one' }] });
  editor.focus(); paste(editor, '<p><img src="/api/gallery/images/image_one/file" width="480" alt="Safe"><img src="/api/gallery/images/image_one/file" width="999999" style="width:999999px" alt="Invalid"></p>');
  assert.ok(editor.getMarkdown().includes('![Safe](gallery:image_one#width=480)'));
  assert.ok(editor.getMarkdown().includes('![Invalid](gallery:image_one)'));
  assert.deepEqual(Array.from(editor.dom.querySelectorAll('img[src]'), image => image.getAttribute('width')), ['480', null]);
});
