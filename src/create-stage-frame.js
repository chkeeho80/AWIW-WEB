// Shared stage-first frame for Create tabs.
// The result owns the stage; a floating composer carries the recipe chips and
// the request; every setting lives in one deck that rises out of the composer
// (create-settings-deck.css).
// Tabs keep their own forms and listeners: the frame only arranges them.
import { pageZoom } from './ui-geometry.js';

const OPEN_KEY = 'awiw.create.stageFrame.drawer.v1';

function readOpenPreference(storage, kind) {
  try { return JSON.parse(storage?.getItem(OPEN_KEY) || '{}')?.[kind] === true; } catch { return false; }
}
function writeOpenPreference(storage, kind, open) {
  try { const value = JSON.parse(storage?.getItem(OPEN_KEY) || '{}') || {}; value[kind] = open; storage?.setItem(OPEN_KEY, JSON.stringify(value)); } catch {}
}

/** One row of recipe chips. Each chip opens the drawer at its section. */
export function renderStageRecipe({ chips = [], allLabel = 'All settings', all = true, esc = value => String(value ?? '') } = {}) {
  // A plain chip only states a fact: nothing behind it to open.
  const inner = item => `${item.dot ? `<i class="sf-dot" style="--sf-dot:${esc(item.dot)}"></i>` : ''}${item.label ? `<span>${esc(item.label)}</span>` : ''}${item.value ? `<b>${esc(item.value)}</b>` : ''}`;
  const chip = item => item.plain ? `<span class="sf-chip is-plain${item.strong ? ' is-strong' : ''}">${inner(item)}</span>` : `<button type="button" class="sf-chip${item.strong ? ' is-strong' : ''}" data-sf-open="${esc(item.section || '')}" title="${esc(item.title || item.label)}">${item.dot ? `<i class="sf-dot" style="--sf-dot:${esc(item.dot)}"></i>` : ''}${item.label ? `<span>${esc(item.label)}</span>` : ''}${item.value ? `<b>${esc(item.value)}</b>` : ''}</button>`;
  return `<div class="sf-recipe" data-sf-recipe>${chips.filter(Boolean).map(chip).join('')}${all ? `<button type="button" class="sf-chip sf-chip-all" data-sf-open="" aria-expanded="false" data-sf-all>${allLabel ? `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/></svg>${esc(allLabel)}` : ''}</button>` : ''}</div>`;
}

/** Paints the recipe row only when its markup changed, so hover and focus survive. */
export function paintStageRecipe(slot, markup) {
  if (!slot || slot.dataset.sfMarkup === markup) return;
  const focused = slot.contains(slot.ownerDocument.activeElement) ? slot.ownerDocument.activeElement.dataset.sfOpen : null;
  slot.dataset.sfMarkup = markup; slot.innerHTML = markup;
  if (focused !== null) slot.querySelector(`[data-sf-open="${CSS.escape(focused)}"]`)?.focus();
}

/** Blurred copy of the current result behind the stage. */
export function paintStageWash(slot, url) {
  if (!slot) return;
  const next = typeof url === 'string' && url ? url : '';
  if (slot.dataset.sfWash === next) return;
  slot.dataset.sfWash = next;
  const image = slot.ownerDocument.createElement('img');
  image.alt = ''; image.decoding = 'async'; image.className = 'sf-wash-image';
  if (next) image.src = next;
  const previous = [...slot.children];
  slot.append(image);
  (globalThis.requestAnimationFrame || (fn => setTimeout(fn, 16)))(() => { image.classList.add('is-shown'); for (const item of previous) { item.classList.remove('is-shown'); setTimeout(() => item.remove(), 900); } });
}

/**
 * Drawer and composer measurement for one tab.
 * frame: the element that carries data-sf-drawer and --sf-composer.
 * sections: { name: selector } inside the drawer panel.
 */
export function createStageFrame({ kind, storage = globalThis.localStorage, sections = {}, onToggle = () => {} } = {}) {
  let frame = null, observer = null, viewportObserver = null, keyHandler = null, open = readOpenPreference(storage, kind);
  function panel() { return frame?.querySelector('[data-sf-drawer-panel]'); }
  function paint() {
    if (!frame) return;
    frame.dataset.sfDrawer = open ? 'open' : 'closed';
    for (const control of frame.querySelectorAll('[data-sf-all],[data-sf-toggle]')) control.setAttribute('aria-expanded', String(open));
    for (const control of frame.ownerDocument.querySelectorAll(`[data-sf-toggle="${kind}"]`)) { control.setAttribute('aria-expanded', String(open)); control.classList.toggle('is-on', open); }
    // Only the wide frame turns the settings into a drawer; narrower layouts keep them in the page.
    const drawer = panel(); if (drawer) drawer.inert = !open && frame.ownerDocument.documentElement.dataset.uiViewport === 'wide';
  }
  function setOpen(value, section) {
    const next = Boolean(value);
    if (next !== open) { open = next; writeOpenPreference(storage, kind, open); paint(); onToggle(open); }
    if (open && section) reveal(section);
  }
  function reveal(section) {
    const drawer = panel(), selector = sections[section];
    const target = selector ? drawer?.querySelector(selector) : null;
    if (!drawer || !target) return;
    if (target.tagName === 'DETAILS') target.open = true;
    const scroller = drawer.querySelector('[data-sf-drawer-scroll]') || drawer;
    const top = (target.getBoundingClientRect().top - scroller.getBoundingClientRect().top) / pageZoom() + scroller.scrollTop - 8;
    scroller.scrollTo({ top, behavior: 'smooth' });
    target.classList.remove('sf-flash'); void target.offsetWidth; target.classList.add('sf-flash');
    setTimeout(() => target.classList.remove('sf-flash'), 1100);
    const field = target.querySelector('input:not([type=hidden]),select,textarea');
    if (field) setTimeout(() => field.focus({ preventScroll: true }), 320);
  }
  function onClick(event) {
    if (event.target.closest?.('[data-sf-toggle]') && frame?.contains(event.target)) { setOpen(!open); return; }
    const chip = event.target.closest?.('[data-sf-open]');
    if (chip && frame?.contains(chip)) {
      const section = chip.dataset.sfOpen;
      if (!section && open) setOpen(false); else setOpen(true, section);
      return;
    }
    if (event.target.closest?.('[data-sf-close]') && frame?.contains(event.target)) { setOpen(false); return; }
    // The dimmed page behind the open deck is the frame's own ::after layer.
    if (open && event.target === frame) setOpen(false);
  }
  function mount(element) {
    unmount(); frame = element; if (!frame) return;
    frame.addEventListener('click', onClick);
    keyHandler = event => { if (event.key === 'Escape' && open && !event.defaultPrevented && !frame.ownerDocument.querySelector('dialog[open]')) { setOpen(false); } };
    frame.ownerDocument.addEventListener('keydown', keyHandler);
    const composer = frame.querySelector('[data-sf-composer]'), Resize = globalThis.ResizeObserver;
    if (composer && typeof Resize === 'function') {
      observer = new Resize(() => frame?.style.setProperty('--sf-composer', `${Math.ceil(composer.offsetHeight)}px`));
      observer.observe(composer);
    }
    const Mutation = globalThis.MutationObserver;
    if (typeof Mutation === 'function') { viewportObserver = new Mutation(() => paint()); viewportObserver.observe(frame.ownerDocument.documentElement, {attributes:true,attributeFilter:['data-ui-viewport']}); }
    paint();
  }
  function unmount() {
    frame?.removeEventListener('click', onClick);
    if (keyHandler) frame?.ownerDocument.removeEventListener('keydown', keyHandler);
    observer?.disconnect(); viewportObserver?.disconnect(); observer = viewportObserver = null; keyHandler = null; frame = null;
  }
  return { mount, unmount, paint, isOpen: () => open, open: section => setOpen(true, section), close: () => setOpen(false), toggle: () => setOpen(!open) };
}
