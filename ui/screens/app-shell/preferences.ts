// The size of the app's text and buttons: kept in each browser, because screens differ. Whether it moves: the same in every browser.
// The size is measured before the page draws (public/ui-scale.js, a script of its own in index.html).
import { keepChoice } from '../../../shared/app-choices.js';
import type { SettingsContext } from '../settings/index.ts';

type Size = ReturnType<SettingsContext['screen']['scale']>;
declare global { interface Window { awiwUiScale: { snapshot(): Size; set(preference: string): boolean } } }

const MOTION = 'awiw.reduce-motion';
const reduced = () => document.documentElement.dataset.motion === 'reduced';
const apply = (value: boolean) => { document.documentElement.dataset.motion = value ? 'reduced' : 'full'; };

/** AWIW's own setting decides; Windows' animation setting is never asked. */
export function startMotion() {
  let saved = false;
  try { saved = localStorage.getItem(MOTION) === 'true'; } catch { /* This browser keeps nothing: AWIW moves. */ }
  apply(saved);
  // Chosen in another window: this one follows, and the settings page shows it.
  addEventListener('storage', event => { if (event.key === MOTION) { apply(event.newValue === 'true'); dispatchEvent(new Event('awiw:motionchange')); } });
}

export const screenPreferences: SettingsContext['screen'] = {
  scale: () => window.awiwUiScale.snapshot(),
  setScale: preference => { window.awiwUiScale.set(preference); },
  reducedMotion: reduced,
  setReducedMotion(value) {
    apply(value);
    try { keepChoice(localStorage, MOTION, String(value)); return true; } catch { return false; }
  },
};
