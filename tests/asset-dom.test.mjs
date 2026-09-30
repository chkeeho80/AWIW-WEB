import test from 'node:test';
import assert from 'node:assert/strict';
import { patchAssetCards, patchAssetWorkspace, patchAssetMedia } from '../src/asset-dom.js';

// Minimal tree primitives make node identity, order and image reuse observable.
class Element {
  constructor(tag, attrs = {}, children = [], text = '') { this.tag = tag; this.attrs = { ...attrs }; this.children = []; this.text = text; for (const node of children) this.insertBefore(node, null); }
  get className() { return this.attrs.class || ''; } set className(value) { this.attrs.class = value; }
  get classList() { return this.className.split(/\s+/); }
  get outerHTML() { return `<${this.tag}${Object.entries(this.attrs).map(([key, value]) => ` ${key}="${value}"`).join('')}>${this.text}${this.children.map(node => node.outerHTML).join('')}</${this.tag}>`; }
  get firstElementChild() { return this.children[0] || null; }
  get nextElementSibling() { return this.parent?.children[this.parent.children.indexOf(this) + 1] || null; }
  getAttribute(name) { return this.attrs[name] ?? null; }
  matches(selector) { if(selector.includes(','))return selector.split(',').some(part=>this.matches(part.trim()));const attr=selector.match(/^\[([^\]=]+)(?:="([^"]*)")?\]$/);return attr?Object.hasOwn(this.attrs,attr[1])&&(attr[2]===undefined||this.attrs[attr[1]]===attr[2]):selector.startsWith('.')?this.classList.includes(selector.slice(1)):selector===this.tag; }
  querySelectorAll(selector) { return this.children.flatMap(node => [...(node.matches(selector) ? [node] : []), ...node.querySelectorAll(selector)]); }
  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
  insertBefore(node, before) { if (node === before) return; node.remove(); node.parent = this; this.children.splice(before ? this.children.indexOf(before) : this.children.length, 0, node); }
  replaceWith(node) { const parent = this.parent; parent.insertBefore(node, this); this.remove(); }
  remove() { if (!this.parent) return; const at = this.parent.children.indexOf(this); if (at >= 0) this.parent.children.splice(at, 1); this.parent = null; }
}
const card = (id, caption = id, src = `/thumb/${id}`) => new Element('article', { class: 'card', 'data-card': id }, [new Element('img', { src }), new Element('span', {}, [], caption)]);
const grid = cards => new Element('div', { class: 'gallery-grid small' }, cards);

test('polling keeps a paused detail video and all its parents connected while updating metadata', () => {
  const tree = (caption, media = 'video-one') => new Element('section', { class: 'asset-detail' }, [new Element('header', { class: 'asset-detail-header' }, [], caption), new Element('div', { class: 'asset-detail-grid' }, [new Element('div', { class: 'asset-detail-visual' }, [new Element('span', { class: 'asset-video', 'data-asset-media-key': media }, [new Element('video', { 'data-video-src': '/video/' + media })])]), new Element('div', { class: 'asset-detail-content' }, [], caption)])]);
  const before = tree('Old'), visual = before.querySelector('.asset-detail-visual'), holder = before.querySelector('.asset-video'), video = before.querySelector('video');
  video.attrs.src = '/video/video-one'; video.currentTime = 12; video.paused = true; holder.attrs['data-video-state'] = 'paused'; let detachments = 0;
  for (const element of [visual, holder, video]) { const remove = element.remove.bind(element); element.remove = () => { detachments++; remove(); }; }
  assert.equal(patchAssetMedia(before, tree('New sync metadata')), true);
  assert.equal(before.querySelector('video'), video); assert.equal(before.querySelector('.asset-detail-visual'), visual); assert.equal(video.currentTime, 12); assert.equal(video.paused, true); assert.equal(detachments, 0); assert.equal(before.querySelector('.asset-detail-content').text, 'New sync metadata');
  assert.equal(patchAssetMedia(before, tree('Next example', 'video-two')), false, 'A changed media identity is replaced normally');
});

test('changed metadata retains the decoded image while added and removed assets reconcile by identity', () => {
  const one = card('one'), two = card('two'), removed = card('removed'), originalImage = two.querySelector('img'); originalImage.decoded = true;
  const before = grid([one, two, removed]);
  patchAssetCards(before, grid([card('one'), card('new'), card('two', 'Updated metadata')]), 'data-card');
  assert.deepEqual(before.children.map(node => node.getAttribute('data-card')), ['one', 'new', 'two']);
  assert.equal(before.children[0], one); assert.equal(before.children[2].querySelector('img'), originalImage); assert.equal(originalImage.decoded, true); assert.equal(removed.parent, null);
  const newCard = before.children[1];
  patchAssetCards(before, grid([card('two', 'Updated metadata'), card('one'), card('new')]), 'data-card');
  assert.deepEqual(before.children.map(node => node.getAttribute('data-card')), ['two', 'one', 'new']); assert.equal(before.children[1], one); assert.equal(before.children[2], newCard);
  patchAssetCards(before, grid([card('two', 'Updated metadata', '/thumb/two?v=2')]), 'data-card');
  assert.notEqual(before.children[0].querySelector('img'), originalImage, 'Only a new preview revision replaces the image'); assert.equal(before.children.length, 1);
});

test('progress-only workspace refresh preserves the gallery grid and a focused search input', () => {
  const input = new Element('input', { 'data-g-search': '', value: '' }); input.value = 'Live query'; input.focused = true;
  const images = grid([card('one')]), originalCard = images.children[0];
  const before = new Element('section', { class: 'gallery-main' }, [new Element('div', { class: 'gallery-toolbar' }, [input]), new Element('div', { class: 'gallery-progress' }, [], '10 / 40'), images]);
  const next = new Element('section', { class: 'gallery-main' }, [new Element('div', { class: 'gallery-toolbar' }, [new Element('input', { 'data-g-search': '', value: 'Live query' })]), new Element('div', { class: 'gallery-progress' }, [], '20 / 40'), grid([card('one')])]);
  patchAssetWorkspace(before, next, { gridSelector: '.gallery-grid', cardAttribute: 'data-card', inputSelector: '[data-g-search]' });
  assert.equal(before.querySelector('[data-g-search]'), input); assert.equal(input.focused, true); assert.equal(input.value, 'Live query');
  assert.equal(before.querySelector('.gallery-grid'), images); assert.equal(images.children[0], originalCard); assert.equal(before.querySelector('.gallery-progress').text, '20 / 40');
});

test('empty placeholders can be replaced by the first discovered cards and restored after a filtered empty result', () => {
  const before = grid([new Element('div', { class: 'empty' }, [], 'Discovering')]);
  patchAssetCards(before, grid([card('first')]), 'data-card'); assert.equal(before.children.length, 1); assert.equal(before.children[0].getAttribute('data-card'), 'first');
  patchAssetCards(before, grid([new Element('div', { class: 'empty' }, [], 'No matches')]), 'data-card'); assert.equal(before.children.length, 1); assert.equal(before.children[0].text, 'No matches');
});

test('a debounced Gallery filter update retains the focused field and its cursor while enabling Clear', () => {
  const model=new Element('input',{'data-g-select':'baseModel',value:''});model.value='Illustrious';model.focused=true;model.selectionStart=7;model.selectionEnd=7;
  const oldFilter=new Element('div',{class:'gallery-filters'},[new Element('input',{'data-g-select':'minWidth',value:''}),model,new Element('button',{'data-g-action':'clear-filters',disabled:''})]);
  const before=new Element('section',{class:'gallery-main'},[oldFilter,grid([card('one')])]);
  const next=new Element('section',{class:'gallery-main'},[new Element('div',{class:'gallery-filters'},[new Element('input',{'data-g-select':'minWidth',value:''}),new Element('input',{'data-g-select':'baseModel',value:'Illustrious'}),new Element('button',{'data-g-action':'clear-filters'})]),grid([card('one')])]);
  patchAssetWorkspace(before,next,{gridSelector:'.gallery-grid',cardAttribute:'data-card',inputSelector:'[data-g-search],[data-g-select="baseModel"]'});
  assert.equal(before.querySelector('[data-g-select="baseModel"]'),model);assert.equal(model.focused,true);assert.equal(model.value,'Illustrious');assert.equal(model.selectionStart,7);assert.equal(model.selectionEnd,7);assert.equal(before.querySelector('[data-g-action="clear-filters"]').getAttribute('disabled'),null);
});

test('background Gallery updates leave query controls connected instead of reparenting active inputs', () => {
  const input=new Element('input',{'data-g-search':'',value:'old'});input.value='';input.focused=true;
  const toolbar=new Element('div',{class:'gallery-toolbar'},[input]),filters=new Element('div',{class:'gallery-filters'},[new Element('input',{'data-g-select':'baseModel',value:'Pony'})]);
  const before=new Element('section',{class:'gallery-main'},[toolbar,filters,grid([card('one')])]);
  const next=new Element('section',{class:'gallery-main'},[new Element('div',{class:'gallery-toolbar'},[new Element('input',{'data-g-search':'',value:''})]),new Element('div',{class:'gallery-filters'},[new Element('input',{'data-g-select':'baseModel',value:''})]),grid([card('one'),card('two')])]);
  let detached=0;const remove=input.remove.bind(input);input.remove=()=>{detached++;remove();};
  patchAssetWorkspace(before,next,{gridSelector:'.gallery-grid',cardAttribute:'data-card',inputSelector:'[data-g-search]',preserveSelectors:['.gallery-toolbar','.gallery-filters']});
  assert.equal(before.querySelector('.gallery-toolbar'),toolbar);assert.equal(before.querySelector('.gallery-filters'),filters);assert.equal(input.value,'');assert.equal(input.focused,true);assert.equal(detached,0);assert.equal(before.querySelector('.gallery-grid').children.length,2);
});

test('appending and updating Gallery cards retains the independent scrolling pane and decoded images', () => {
  const one = card('one'), two = card('two'), image = two.querySelector('img');
  image.decoded = true;
  const images = grid([one, two]);
  const pane = new Element('div', { class: 'asset-library-scroll' }, [images, new Element('div', { class: 'gallery-more' }, [], 'Load more')]);
  pane.scrollTop = 870; pane.scrollLeft = 9;
  const before = new Element('section', { class: 'gallery-main' }, [pane]);
  const next = new Element('section', { class: 'gallery-main' }, [new Element('div', { class: 'asset-library-scroll' }, [grid([card('one'), card('two', 'Updated metadata'), card('three')])])]);
  let detached = 0;
  for (const node of [pane, images, one]) { const remove = node.remove.bind(node); node.remove = () => { detached++; remove(); }; }

  patchAssetWorkspace(before, next, { gridSelector: '.gallery-grid', cardAttribute: 'data-card', inputSelector: '[data-g-search]' });

  assert.equal(before.querySelector('.asset-library-scroll'), pane);
  assert.equal(pane.scrollTop, 870); assert.equal(pane.scrollLeft, 9);
  assert.equal(before.querySelector('.gallery-grid'), images);
  assert.deepEqual(images.children.map(node => node.getAttribute('data-card')), ['one', 'two', 'three']);
  assert.equal(images.children[1].querySelector('img'), image); assert.equal(image.decoded, true);
  assert.equal(before.querySelector('.gallery-more'), null); assert.equal(detached, 0);
});

test('a nested grid update keeps an active video and its scrolling parent chain connected', () => {
  const videoCard = caption => new Element('article', { class: 'card', 'data-card': 'video' }, [new Element('span', { class: 'asset-video', 'data-asset-media-key': 'cover-video' }, [new Element('video', { 'data-video-src': '/video/cover' })]), new Element('span', { class: 'caption' }, [], caption)]);
  const originalCard = videoCard('Old metadata'), video = originalCard.querySelector('video'), holder = originalCard.querySelector('.asset-video');
  video.currentTime = 7; video.paused = false;
  const images = grid([originalCard]), pane = new Element('div', { class: 'asset-library-scroll' }, [images]);
  pane.scrollTop = 321; pane.scrollLeft = 0;
  const before = new Element('section', { class: 'gallery-main' }, [pane]);
  const next = new Element('section', { class: 'gallery-main' }, [new Element('div', { class: 'asset-library-scroll' }, [grid([videoCard('New metadata'), card('new')])])]);
  let detached = 0;
  for (const node of [pane, images, originalCard, holder, video]) { const remove = node.remove.bind(node); node.remove = () => { detached++; remove(); }; }

  patchAssetWorkspace(before, next, { gridSelector: '.gallery-grid', cardAttribute: 'data-card' });

  assert.equal(before.querySelector('video'), video); assert.equal(video.currentTime, 7); assert.equal(video.paused, false);
  assert.equal(originalCard.querySelector('.caption').text, 'New metadata');
  assert.equal(pane.scrollTop, 321); assert.equal(detached, 0);
});

test('empty and populated Gallery states reuse the scrolling pane instead of accumulating old content', () => {
  const pane = new Element('div', { class: 'asset-library-scroll' }, [new Element('div', { class: 'gallery-empty' }, [], 'No images')]);
  pane.scrollTop = 0; pane.scrollLeft = 0;
  const before = new Element('section', { class: 'gallery-main' }, [pane]);
  const next = content => new Element('section', { class: 'gallery-main' }, [new Element('div', { class: 'asset-library-scroll' }, content)]);
  const options = { gridSelector: '.gallery-grid', cardAttribute: 'data-card' };

  patchAssetWorkspace(before, next([grid([card('one')]), new Element('div', { class: 'gallery-more' }, [], 'Load more')]), options);
  assert.equal(before.querySelector('.asset-library-scroll'), pane); assert.equal(before.querySelector('.gallery-empty'), null); assert.equal(pane.children.length, 2);
  patchAssetWorkspace(before, next([new Element('div', { class: 'gallery-empty' }, [], 'No matches')]), options);
  assert.equal(before.querySelector('.asset-library-scroll'), pane); assert.equal(before.querySelector('.gallery-grid'), null); assert.equal(before.querySelector('.gallery-more'), null);
  assert.equal(pane.children.length, 1); assert.equal(pane.children[0].text, 'No matches');
});
