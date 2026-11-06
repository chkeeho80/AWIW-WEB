import { logicalRect, logicalViewport } from './ui-geometry.js';

const controllers = new WeakMap();
let nextId = 0;

const available = option => !!option && !option.disabled && !option.hidden && !option.closest('optgroup[disabled], optgroup[hidden]');
const caption = option => option?.label ?? '';

// Keep the select as the caller's value/change boundary; only its presentation changes.
export function enhanceChoicePickers(root, { selector = 'select[data-choice-picker]', signal } = {}) {
  if (!root?.querySelectorAll || signal?.aborted) return { sync() {}, destroy() {} };
  let registry = controllers.get(root);
  if (!registry) controllers.set(root, registry = new Map());
  if (registry.has(selector)) {
    const existing = registry.get(selector);
    existing.sync();
    return existing;
  }
  const document = root.ownerDocument || root, window = document.defaultView;
  if (!window) return { sync() {}, destroy() {} };
  const entries = new Map();
  let destroyed = false;
  function sync() {
    if (destroyed) return;
    const selects = new Set([...root.querySelectorAll(selector)].filter(element => element.tagName === 'SELECT' && !element.multiple));
    if (root.matches?.(selector) && root.tagName === 'SELECT' && !root.multiple) selects.add(root);
    for (const [select, entry] of entries) if (!selects.has(select) || !entry.wrapper.parentNode) {
      entry.destroy();
      entries.delete(select);
    }
    for (const select of selects) {
      if (!entries.has(select)) entries.set(select, createPicker(select, document, window));
      entries.get(select).sync();
    }
  }
  function destroy() {
    if (destroyed) return;
    destroyed = true;
    observer?.disconnect();
    signal?.removeEventListener('abort', destroy);
    for (const entry of entries.values()) entry.destroy();
    entries.clear();
    registry.delete(selector);
  }
  // Watch only select-related mutations. Changes made by the picker itself must
  // not create a render/MutationObserver loop in a frequently updated toolbar.
  const containsSelect = node => node.nodeType === 1 && (node.matches?.(selector) || node.querySelector?.(selector));
  const observer = window.MutationObserver ? new window.MutationObserver(changes => {
    if (changes.some(change => [...change.addedNodes, ...change.removedNodes].some(containsSelect))) sync();
  }) : null;
  const controller = { sync, destroy };
  registry.set(selector, controller);
  observer?.observe(root, { childList: true, subtree: true });
  signal?.addEventListener('abort', destroy, { once: true });
  sync();
  return controller;
}

function createPicker(select, document, window) {
  const saved = new Map(['hidden', 'tabindex', 'aria-hidden', 'data-choice-picker-native'].map(name => [name, select.getAttribute(name)]));
  const wrapper = document.createElement('span');
  wrapper.className = 'choice-picker';
  const name = document.createElement('span');
  name.className = 'choice-picker-name';
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'choice-picker-trigger';
  button.setAttribute('role', 'combobox');
  button.setAttribute('aria-haspopup', 'listbox');
  button.setAttribute('aria-expanded', 'false');
  const value = document.createElement('span');
  value.className = 'choice-picker-value';
  const chevron = document.createElement('span');
  chevron.className = 'choice-picker-chevron';
  chevron.setAttribute('aria-hidden', 'true');
  button.append(value, chevron);
  wrapper.append(name, button);
  select.after(wrapper);
  select.hidden = true;
  select.setAttribute('data-choice-picker-native', '');
  select.tabIndex = -1;
  select.setAttribute('aria-hidden', 'true');
  const list = document.createElement('div');
  list.id = `choice-picker-${++nextId}`;
  list.className = 'choice-picker-list';
  list.setAttribute('role', 'listbox');
  button.setAttribute('aria-controls', list.id);
  let opened = false, destroyed = false, active = -1, options = [], usable = [], optionElements = [], signature = '', typeahead = '', typeaheadAt = 0;
  const listeners = [];
  const listen = (target, event, callback, options) => {
    target.addEventListener(event, callback, options);
    listeners.push(() => target.removeEventListener(event, callback, options));
  };
  function label() {
    const labelledBy = select.getAttribute('aria-labelledby');
    if (labelledBy) return labelledBy.split(/\s+/).map(id => document.getElementById(id)?.textContent || '').join(' ').trim();
    return select.getAttribute('aria-label') || [...(select.labels || [])].map(element => {
      const clone = element.cloneNode(true);
      clone.querySelectorAll('select,.choice-picker').forEach(child => child.remove());
      return clone.textContent.trim();
    }).join(' ') || select.name || '';
  }
  function close({ focus = false } = {}) {
    if (!opened) return;
    opened = false;
    list.remove();
    button.setAttribute('aria-expanded', 'false');
    button.removeAttribute('aria-activedescendant');
    typeahead = '';
    if (focus && button.isConnected && !button.hidden) button.focus({ preventScroll: true });
  }
  function position() {
    if (!opened) return;
    const box = logicalRect(button), viewport = logicalViewport(window);
    const originX = viewport.left, originY = viewport.top;
    const {width,height} = viewport;
    const margin = 8, gap = 5, right = originX + width, bottom = originY + height;
    if (box.bottom < originY || box.top > bottom || box.right < originX || box.left > right || !select.isConnected) { close(); return; }
    const below = Math.max(0, bottom - box.bottom - margin - gap), above = Math.max(0, box.top - originY - margin - gap);
    const desired = Math.min(320, options.filter(option => !option.hidden && !option.closest('optgroup[hidden]')).length * 40 + 12);
    const up = below < desired && above > below;
    const maxHeight = Math.max(0, Math.min(320, up ? above : below));
    list.style.width = `${Math.min(Math.max(box.width, 200), Math.max(0, width - margin * 2))}px`;
    list.style.maxHeight = `${maxHeight}px`;
    list.style.left = `${Math.max(originX + margin, Math.min(box.left, right - margin - parseFloat(list.style.width)))}px`;
    list.style.top = `${up ? Math.max(originY + margin, box.top - gap - Math.min(list.scrollHeight || desired, maxHeight)) : box.bottom + gap}px`;
    list.dataset.placement = up ? 'above' : 'below';
  }
  function highlight(index, scroll = true) {
    active = index;
    optionElements.forEach((element, optionIndex) => element?.classList.toggle('is-active', optionIndex === active));
    if (optionElements[active]) {
      button.setAttribute('aria-activedescendant', optionElements[active].id);
      if (scroll) optionElements[active].scrollIntoView?.({ block: 'nearest' });
    } else button.removeAttribute('aria-activedescendant');
  }
  function renderOptions() {
    list.replaceChildren();
    optionElements = options.map((option, index) => {
      if (option.hidden || option.closest('optgroup[hidden]')) return null;
      const item = document.createElement('div');
      item.id = `${list.id}-${index}`;
      item.className = 'choice-picker-option';
      item.dataset.index = String(index);
      item.setAttribute('role', 'option');
      item.setAttribute('aria-selected', String(index === select.selectedIndex));
      item.setAttribute('aria-disabled', String(!available(option)));
      item.textContent = caption(option);
      list.append(item);
      return item;
    });
  }
  function sync() {
    if (destroyed) return;
    options = [...select.options];
    usable = options.map((option, index) => available(option) ? index : -1).filter(index => index >= 0);
    const selected = options[select.selectedIndex];
    const text = caption(selected) || (options.length === 1 ? caption(options[0]) : '');
    const accessibleLabel = label();
    value.textContent = name.textContent = text;
    name.title = button.title = text;
    button.setAttribute('aria-label', accessibleLabel || text);
    list.setAttribute('aria-label', accessibleLabel || text);
    button.disabled = select.disabled;
    // A selected disabled placeholder still needs a way to choose its sole value.
    const isStatic = usable.length <= 1 && (!usable.length || usable.includes(select.selectedIndex));
    wrapper.classList.toggle('choice-picker--static', isStatic);
    wrapper.classList.toggle('choice-picker--disabled', select.disabled);
    name.hidden = !isStatic;
    button.hidden = isStatic;
    if (isStatic || select.disabled) close();
    const nextSignature = JSON.stringify(options.map(option => [caption(option), option.value, available(option), option.hidden, !!option.closest('optgroup[hidden]'), option.selected]));
    if (nextSignature !== signature) { signature = nextSignature; renderOptions(); }
    if (opened) {
      if (!usable.includes(active)) active = usable.includes(select.selectedIndex) ? select.selectedIndex : usable[0];
      highlight(active, false);
      position();
    }
  }
  function open(start) {
    sync();
    if (button.hidden || button.disabled || !usable.length) return;
    opened = true;
    // Portal out of scrolling toolbars, but stay in an open dialog's top layer.
    (select.closest('dialog[open]') || document.body).append(list);
    button.setAttribute('aria-expanded', 'true');
    active = start ?? (usable.includes(select.selectedIndex) ? select.selectedIndex : usable[0]);
    position();
    highlight(active);
  }
  function choose(index) {
    if (!available(options[index]) || button.disabled) return;
    const changed = index !== select.selectedIndex;
    select.selectedIndex = index;
    close({ focus: true });
    sync();
    if (changed) {
      select.dispatchEvent(new window.Event('input', { bubbles: true }));
      select.dispatchEvent(new window.Event('change', { bubbles: true }));
    }
  }
  listen(button, 'click', () => opened ? close() : open());
  listen(button, 'keydown', event => {
    if (event.key === 'Escape') { if (opened) { event.preventDefault(); event.stopPropagation(); close({ focus: true }); } return; }
    if (event.key === 'Tab') { close(); return; }
    if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
      event.preventDefault();
      if (!opened) open(event.key === 'Home' ? usable[0] : event.key === 'End' ? usable.at(-1) : undefined);
      else {
        const offset = usable.indexOf(active);
        highlight(event.key === 'Home' ? usable[0] : event.key === 'End' ? usable.at(-1) : usable[Math.max(0, Math.min(usable.length - 1, offset + (event.key === 'ArrowDown' ? 1 : -1)))]);
      }
      return;
    }
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      if (opened) choose(active); else open();
      return;
    }
    if (event.key.length === 1 && !event.ctrlKey && !event.altKey && !event.metaKey) {
      event.preventDefault();
      const now = Date.now();
      typeahead = now - typeaheadAt > 700 ? event.key : typeahead + event.key;
      typeaheadAt = now;
      if (!opened) open();
      const match = usable.find(index => caption(options[index]).toLocaleLowerCase().startsWith(typeahead.toLocaleLowerCase()));
      if (match != null) highlight(match);
    }
  });
  listen(list, 'pointerdown', event => event.preventDefault());
  listen(list, 'click', event => {
    const item = event.target.closest('[data-index]');
    if (item && list.contains(item)) choose(Number(item.dataset.index));
  });
  listen(list, 'pointermove', event => {
    const item = event.target.closest('[data-index]');
    if (item && available(options[Number(item.dataset.index)])) highlight(Number(item.dataset.index), false);
  });
  listen(document, 'pointerdown', event => { if (opened && !wrapper.contains(event.target) && !list.contains(event.target)) close(); }, true);
  listen(document, 'focusin', event => { if (opened && !wrapper.contains(event.target) && !list.contains(event.target)) close(); });
  listen(document, 'scroll', event => { if (opened && !list.contains(event.target)) position(); }, true);
  listen(window, 'resize', position);
  listen(window, 'awiw:uiscalechange', position);
  if (window.visualViewport) { listen(window.visualViewport, 'resize', position); listen(window.visualViewport, 'scroll', position); }
  listen(select, 'change', sync);
  listen(select, 'input', sync);
  if (select.form) listen(select.form, 'reset', () => window.queueMicrotask(sync));
  const observer = window.MutationObserver ? new window.MutationObserver(sync) : null;
  observer?.observe(select, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['disabled', 'hidden', 'selected', 'value', 'label', 'aria-label', 'aria-labelledby'] });
  sync();
  return { wrapper, sync, destroy() {
    if (destroyed) return;
    destroyed = true;
    close();
    observer?.disconnect();
    listeners.forEach(remove => remove());
    wrapper.remove();
    for (const [attribute, original] of saved) original === null ? select.removeAttribute(attribute) : select.setAttribute(attribute, original);
  } };
}
