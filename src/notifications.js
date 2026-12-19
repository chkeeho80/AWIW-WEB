import { enKo as text } from '../shared/i18n.js';
import { isMotionReduced } from './motion.js';

const paths = {
  success: 'M5 12l4 4L19 6',
  error: 'M12 8v5m0 3h.01M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18',
  info: 'M12 11v5m0-8h.01M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18',
};
// One notification surface for manual actions. Owners report their actual result;
// automatic persistence keeps its status in the workspace rather than calling show.
export function createNotifications({ host, getBottomOffset, setTimer = setTimeout, clearTimer = clearTimeout, now = Date.now } = {}) {
  const doc = host.ownerDocument, entries = new Set();
  const home = host.parentNode, anchor = doc.createComment('notification host');
  home?.insertBefore(anchor, host);
  let disposed = false;
  host.className = 'toast-stack';
  host.setAttribute('role', 'region');
  host.removeAttribute('aria-live');
  host.setAttribute('aria-label', text('Notifications', '알림'));
  // Popovers paint above dialogs, but must also belong to the modal's subtree
  // to avoid inert controls. Keep the same host when dialogs close or rerender.
  if (typeof host.showPopover === 'function') host.setAttribute('popover', 'manual');

  function activeModal() {
    let dialogs, focused;
    try {
      dialogs = [...doc.querySelectorAll('dialog:modal')];
      focused = doc.activeElement?.closest('dialog:modal');
    } catch { return doc.activeElement?.closest('dialog[open]'); }
    // A window of the new screens (ui/parts/dialog) keeps its <dialog> in its shadow root: the host goes into its notices slot.
    return focused || doc.querySelector('awiw-dialog[open]') || dialogs.at(-1);
  }
  function placeHost() {
    const parent = activeModal() || (home?.isConnected ? home : doc.body);
    if (parent.localName === 'awiw-dialog') host.setAttribute('slot', 'notices'); else host.removeAttribute('slot');
    if (host.parentNode === parent) return;
    const focus = host.contains(doc.activeElement) ? doc.activeElement : null;
    parent.insertBefore(host, anchor.parentNode === parent ? anchor : null);
    focus?.focus({ preventScroll: true });
  }
  function updatePosition() {
    const offset = getBottomOffset?.();
    if (Number.isFinite(offset)) host.style.setProperty('--toast-bottom', Math.max(12, offset) + 'px');
  }
  const observer = new doc.defaultView.MutationObserver(() => {
    if (entries.size) { placeHost(); updatePosition(); syncPopover(); }
  });
  const visible = element => {
    if (!element?.isConnected || !element.matches?.('button, a[href], input, select, textarea, [tabindex], [contenteditable="true"]') || element.matches(':disabled') || element.closest('[hidden], [inert], dialog:not([open])')) return false;
    const modal = activeModal();
    if (modal && !modal.contains(element)) return false;
    for (let node = element; node; node = node.parentElement) {
      const style = doc.defaultView.getComputedStyle(node);
      if (style.display === 'none' || style.visibility === 'hidden') return false;
    }
    return true;
  };

  function syncPopover() {
    if (typeof host.showPopover !== 'function') return;
    try {
      if (entries.size && !host.matches(':popover-open')) host.showPopover();
      else if (!entries.size && host.matches(':popover-open')) host.hidePopover();
    } catch { /* Detached documents retain ordinary fixed-position feedback. */ }
  }
  function remove(entry, immediate = false) {
    if (entry.closing && !immediate) return;
    clearTimer(entry.timer); clearTimer(entry.removal);
    entry.closing = true;
    const focused = entry.node.contains(doc.activeElement);
    if (focused) {
      const next = [...entries].find(item => item !== entry && !item.closing);
      if (next) next.close.focus({ preventScroll: true });
      else if (visible(entry.origin)) entry.origin.focus?.({ preventScroll: true });
      else {
        const scope = activeModal() || doc.querySelector('main') || doc.body;
        const fallback = [...scope.querySelectorAll('button, a[href], input, select, textarea, [tabindex]')].find(element => !host.contains(element) && visible(element));
        (fallback || scope).focus?.({ preventScroll: true });
      }
    }
    const finish = () => {
      entry.node.remove(); entries.delete(entry); syncPopover();
      if (!entries.size) { observer.disconnect(); doc.defaultView.removeEventListener('resize', updatePosition); placeHost(); }
    };
    if (immediate || isMotionReduced(doc)) finish();
    else { entry.node.dataset.state = 'leaving'; entry.removal = setTimer(finish, 160); }
  }
  const held = entry => entry.hovered || entry.focused || entry.expanded;
  function schedule(entry) {
    clearTimer(entry.timer);
    if (!entry.duration || held(entry) || entry.closing) return;
    entry.startedAt = now();
    entry.timer = setTimer(() => remove(entry), Math.max(0, entry.remaining));
  }
  function hold(entry, name, value) {
    const wasHeld = held(entry);
    entry[name] = value;
    if (!wasHeld && held(entry)) {
      entry.remaining = Math.max(0, entry.remaining - (now() - entry.startedAt));
      clearTimer(entry.timer);
    } else if (wasHeld && !held(entry)) schedule(entry);
  }
  function show(value, options = {}) {
    if (disposed) return;
    options ||= {};
    const message = String(value ?? '').trim();
    if (!message) return;
    host.setAttribute('aria-label', text('Notifications', '알림'));
    const kind = Object.hasOwn(paths, options.kind) ? options.kind : 'info';
    const duration = Number.isFinite(options.duration) && options.duration >= 0 ? options.duration : kind === 'error' ? 0 : kind === 'success' ? 2400 : 3600;
    const duplicate = [...entries].find(entry => !entry.closing && entry.kind === kind && entry.message === message);
    if (duplicate) {
      duplicate.duration = duration; duplicate.remaining = duration; schedule(duplicate);
      return;
    }
    while (entries.size >= 3) remove([...entries].find(entry => entry.closing || entry.kind !== 'error') || entries.values().next().value, true);
    const node = doc.createElement('div'); node.className = 'toast-notification'; node.dataset.kind = kind;
    const marker = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
    marker.setAttribute('viewBox', '0 0 24 24'); marker.setAttribute('aria-hidden', 'true');
    marker.classList.add('toast-marker');
    const path = doc.createElementNS(marker.namespaceURI, 'path'); path.setAttribute('d', paths[kind]); marker.append(path);
    const content = doc.createElement('div'); content.className = 'toast-content';
    const announcement = doc.createElement('p'); announcement.className = 'toast-message';
    announcement.setAttribute('role', kind === 'error' ? 'alert' : 'status'); announcement.setAttribute('aria-atomic', 'true');
    const long = message.length > 200 || message.includes('\n');
    announcement.textContent = long ? message.split('\n')[0].slice(0, 200) + (message.split('\n')[0].length > 200 ? '…' : '') : message;
    content.append(announcement);
    const close = doc.createElement('button'); close.type = 'button'; close.className = 'toast-dismiss'; close.textContent = '×';
    close.setAttribute('aria-label', text('Dismiss notification', '알림 닫기'));
    node.append(marker, content, close);
    const entry = { node, close, kind, message, duration, remaining: duration, startedAt: now(), origin: doc.activeElement };
    if (long) {
      const details = doc.createElement('details'), summary = doc.createElement('summary'), full = doc.createElement('p');
      details.className = 'toast-details'; summary.textContent = text('Details', '자세히'); full.textContent = message;
      details.append(summary, full); content.append(details);
      details.addEventListener('toggle', () => hold(entry, 'expanded', details.open));
    }
    close.addEventListener('click', () => remove(entry));
    node.addEventListener('keydown', event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); remove(entry); } });
    node.addEventListener('mouseenter', () => hold(entry, 'hovered', true));
    node.addEventListener('mouseleave', () => hold(entry, 'hovered', false));
    node.addEventListener('focusin', () => hold(entry, 'focused', true));
    node.addEventListener('focusout', event => { if (!node.contains(event.relatedTarget)) hold(entry, 'focused', false); });
    entries.add(entry); placeHost(); updatePosition(); host.append(node); syncPopover(); schedule(entry);
    doc.defaultView.addEventListener('resize', updatePosition);
    observer.observe(doc.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['open', 'hidden'] });
  }
  function clear() { for (const entry of [...entries]) remove(entry, true); }
  function dispose() { clear(); observer.disconnect(); anchor.remove(); disposed = true; }
  return { show, clear, dispose };
}
