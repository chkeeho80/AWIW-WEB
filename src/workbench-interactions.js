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

export function openWorkbenchDrawer(dialog) {
  if (!dialog || dialog.open) return;
  dialog.showModal();
}

export function closeWorkbenchDrawer(dialog) {
  if (dialog?.open) dialog.close();
}
