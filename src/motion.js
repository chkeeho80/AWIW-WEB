// For Reminique's drawings: the app's own "reduce motion" setting (ui/screens/app-shell/preferences.ts marks the page).
export const isMotionReduced = () => document.documentElement.dataset.motion === 'reduced';

/** Calls sync whenever the setting changes, until the signal ends. */
export function observeMotion(sync, signal) {
  const observer = new MutationObserver(sync);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-motion'] });
  signal?.addEventListener('abort', () => observer.disconnect(), { once: true });
}
