// Own the Home deck's interaction and timer without replacing its live cards.
export function createHomeDeck({ root, onOpen = () => {}, onChange = () => {},
  initialIndex = 0, interval = 6000, reducedMotion = false } = {}) {
  if (!root?.querySelectorAll) throw new TypeError('Home deck needs a root element.');
  const cards = [...root.querySelectorAll('[data-home-card]')];
  const dots = [...root.querySelectorAll('[data-home-dot]')];
  const deck = root.querySelector('[data-home-deck]') || cards[0]?.parentElement || root;
  const main = root.matches('[data-home-main]') ? root : root.querySelector('[data-home-main]') || root;
  const doc = root.ownerDocument, win = doc.defaultView;
  const duration = Number.isFinite(Number(interval)) && Number(interval) > 0 ? Number(interval) : 6000;
  const clock = () => win.performance.now();
  const media = win.matchMedia?.('(prefers-reduced-motion: reduce)');
  const listeners = [];
  let index = Math.max(0, Math.min(cards.length - 1, Math.floor(Number(initialIndex) || 0)));
  let mode = 'auto', started = false, disposed = false, timer = null, deadline = 0;
  let remaining = duration, hovering = false, focused = false, requestedReduction = reducedMotion === true;

  // AWIW's explicit Standard preference takes precedence over the OS preference.
  function motionReduced() {
    const setting = doc.documentElement.dataset.motion;
    return requestedReduction || (setting === 'reduced' || setting !== 'full' && !!media?.matches);
  }
  let reduced = motionReduced();
  const hasDeckFocus = target => !!target && (deck.contains(target) || dots.some(dot => dot.contains(target)));
  const canRotate = () => started && mode === 'auto' && cards.length > 1 && !hovering && !focused && !doc.hidden && !reduced;
  function getState() {
    const left = timer === null ? remaining : Math.max(0, deadline - clock());
    return { index, key: cards[index]?.dataset.homeCard || null, mode, paused: !canRotate(),
      remaining: left, interval: duration, progress: 1 - left / duration, reducedMotion: reduced };
  }
  function halt() {
    if (timer === null) return;
    remaining = Math.max(0, deadline - clock());
    win.clearTimeout(timer); timer = null;
  }
  function reconcile(reset = false) {
    if (disposed) return;
    halt();
    if (reset) remaining = duration;
    if (canRotate()) {
      deadline = clock() + remaining;
      timer = win.setTimeout(() => {
        timer = null; index = (index + 1) % cards.length;
        remaining = duration; reconcile();
      }, remaining);
    }
    onChange(getState());
  }
  function start() {
    if (disposed || started) return getState();
    started = true;
    focused = hasDeckFocus(doc.activeElement) && doc.activeElement !== doc.body;
    hovering = deck.matches(':hover');
    reconcile(); return getState();
  }
  function select(value) {
    if (disposed) return getState();
    const next = typeof value === 'string' ? cards.findIndex(card => card.dataset.homeCard === value) : Number(value);
    if (!Number.isInteger(next) || next < 0 || next >= cards.length) return getState();
    index = next; mode = 'selected'; reconcile(true); return getState();
  }
  function resume() {
    if (!disposed) { mode = 'auto'; reconcile(true); }
    return getState();
  }
  function stop() {
    if (!disposed) { started = false; reconcile(); }
    return getState();
  }
  function setReducedMotion(value) {
    requestedReduction = value === true;
    reduced = motionReduced(); reconcile(); return getState();
  }
  function open(next = index) {
    if (!cards[next]) return;
    select(next); onOpen(cards[next].dataset.homeCard, next);
  }
  const editable = target => target.closest('input,textarea,select,[contenteditable]:not([contenteditable="false"]),[role="textbox"]');
  const interactive = target => target.closest('button,a,input,textarea,select,summary,[role="button"],[contenteditable]');
  function listen(target, event, handler) {
    target?.addEventListener(event, handler);
    listeners.push(() => target?.removeEventListener(event, handler));
  }
  listen(root, 'click', event => {
    if (!started || disposed || event.defaultPrevented || !event.target?.closest) return;
    const target = event.target, card = target.closest('[data-home-card]');
    if (card && cards.includes(card)) {
      const next = cards.indexOf(card);
      if (target.closest('[data-home-open]')) { event.preventDefault(); open(next); }
      else if (!interactive(target) || interactive(target) === card) {
        if (mode === 'selected' && index === next) open(next);
        else select(next);
      }
      return;
    }
    const dot = target.closest('[data-home-dot]');
    if (dots.includes(dot)) {
      const value = dot.dataset.homeDot;
      select(value === '' ? dots.indexOf(dot) : Number(value));
      return;
    }
    if (mode === 'selected' && main.contains(target) && !interactive(target) && !win.getSelection()?.toString()) resume();
  });
  listen(root, 'keydown', event => {
    if (!started || disposed || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey
      || !event.target?.closest || editable(event.target)) return;
    const inDeck = hasDeckFocus(event.target);
    if (!inDeck || !cards.length) return;
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      event.preventDefault(); select((index + (event.key === 'ArrowRight' ? 1 : cards.length - 1)) % cards.length);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const direct = event.target.closest('[data-home-open]')?.closest('[data-home-card]');
      if (direct && cards.includes(direct)) open(cards.indexOf(direct));
      else if (mode === 'selected') open();
      else select(index);
    } else if (event.key === 'Escape') { event.preventDefault(); resume(); }
  });
  const enter = event => {
    if (event.pointerType === 'touch' || hovering || disposed) return;
    hovering = true; reconcile();
  };
  const leave = () => { if (!hovering || disposed) return; hovering = false; reconcile(); };
  listen(deck, win.PointerEvent ? 'pointerenter' : 'mouseenter', enter);
  listen(deck, win.PointerEvent ? 'pointerleave' : 'mouseleave', leave);
  listen(root, 'focusin', event => { if (!focused && hasDeckFocus(event.target)) { focused = true; reconcile(); } });
  listen(root, 'focusout', event => {
    if (focused && !hasDeckFocus(event.relatedTarget)) { focused = false; reconcile(); }
  });
  listen(doc, 'visibilitychange', () => reconcile());
  const syncMotion = () => { const next = motionReduced(); if (next !== reduced) { reduced = next; reconcile(); } };
  if (media?.addEventListener) listen(media, 'change', syncMotion);
  else if (media?.addListener) { media.addListener(syncMotion); listeners.push(() => media.removeListener(syncMotion)); }
  const observer = win.MutationObserver ? new win.MutationObserver(syncMotion) : null;
  observer?.observe(doc.documentElement, { attributes: true, attributeFilter: ['data-motion'] });
  function dispose() {
    if (disposed) return;
    halt(); started = false; disposed = true;
    for (const remove of listeners) remove();
    observer?.disconnect();
  }
  return { start, select, resume, stop, dispose, setReducedMotion, getState };
}
