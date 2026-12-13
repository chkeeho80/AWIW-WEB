// Opt-in presentation behavior. Each workspace keeps ownership of its data and actions.
export function mountWorkbenchInteractions(host, signal) {
  const timers = new Map();
  const observed = new Set();
  let observer;
  const areas = () => [...host.querySelectorAll('.workbench-scroll')];
  const update = area => {
    area.dataset.scrollTop = String(area.scrollTop > 2);
    area.dataset.scrollBottom = String(area.scrollHeight - area.clientHeight - area.scrollTop > 3);
  };
  const refresh = () => {
    const current = new Set(areas());
    for (const area of observed) if (!current.has(area)) { observer?.unobserve(area); observed.delete(area); }
    for (const area of current) {
      update(area);
      if (!observed.has(area)) { observer?.observe(area); observed.add(area); }
    }
  };
  host.addEventListener('scroll', event => {
    const area = event.target;
    if (!area.classList?.contains('workbench-scroll')) return;
    update(area);
    area.classList.add('is-scrolling');
    clearTimeout(timers.get(area));
    timers.set(area, setTimeout(() => {
      area.classList.remove('is-scrolling');
      timers.delete(area);
    }, 800));
  }, { capture: true, passive: true, signal });
  host.addEventListener('toggle', refresh, { capture: true, signal });
  const Observer = host.ownerDocument.defaultView?.ResizeObserver;
  observer = Observer ? new Observer(refresh) : null;
  signal?.addEventListener('abort', () => {
    observer?.disconnect();
    for (const timer of timers.values()) clearTimeout(timer);
    timers.clear();
  }, { once: true });
  refresh();
  return refresh;
}

// A click on the dimmed area around an open sheet closes it, as its close button does. Only a press that also began
// outside counts: a text selection dragged out of the sheet must not close it.
const outsideClose = new WeakSet();
function closeFromOutside(dialog) {
  if (outsideClose.has(dialog)) return;
  outsideClose.add(dialog);
  const outside = event => { if (event.target !== dialog) return false; const box = dialog.getBoundingClientRect();
    return event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom; };
  let pressedOutside = false;
  dialog.addEventListener('pointerdown', event => { pressedOutside = outside(event); });
  dialog.addEventListener('click', event => { if (pressedOutside && outside(event)) dialog.close(); pressedOutside = false; });
}

export function openWorkbenchDrawer(dialog) {
  if (!dialog || dialog.open) return;
  closeFromOutside(dialog);
  dialog.showModal();
}

export function closeWorkbenchDrawer(dialog) {
  if (dialog?.open) dialog.close();
}
