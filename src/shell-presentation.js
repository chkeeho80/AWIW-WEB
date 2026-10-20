import { mountShellScrollInsets } from './shell-scroll-insets.js';

// A shared scroll affordance; workspaces keep ownership of their data and actions.
export function mountShellPresentation(doc, signal) {
  mountShellScrollInsets(doc, signal);
  const timers = new Map();
  doc.addEventListener('scroll', event => {
    const area = event.target === doc ? doc.documentElement : event.target;
    if (!area?.classList || (area !== doc.documentElement && !area.closest('#main, #section-navigation'))) return;
    area.classList.add('shell-scroll-active');
    clearTimeout(timers.get(area));
    timers.set(area, setTimeout(() => {
      area.classList.remove('shell-scroll-active');
      timers.delete(area);
    }, 900));
  }, { capture: true, passive: true, signal });
  signal.addEventListener('abort', () => {
    for (const [area, timer] of timers) {
      clearTimeout(timer);
      area.classList.remove('shell-scroll-active');
    }
    timers.clear();
  }, { once: true });
}
