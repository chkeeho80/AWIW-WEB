// Where the star stands at the edge of the window, and whether it is shown at all. The same in every browser.
import { keepChoice } from '../../shared/app-choices.js';
import { invalidateSuggestions, starPreference } from '../../shared/image-pair.js';

/** `y`: how far down, in parts of the window's height. */
export type StarPlace = { left: boolean; y: number; hidden: boolean };
const CHANGED = 'awiw:star-place';

export function starPlace(): StarPlace {
  let kept: Partial<StarPlace> = {};
  try { kept = JSON.parse(localStorage.getItem(starPreference) || '{}') || {}; } catch { /* Where it began. */ }
  return { left: kept.left === true, y: Number.isFinite(kept.y) ? Math.max(.04, Math.min(.96, kept.y!)) : .64, hidden: kept.hidden === true };
}
/** False when this browser could not keep it. */
export function placeStar(change: Partial<StarPlace>) {
  const was = starPlace();
  try { keepChoice(localStorage, starPreference, JSON.stringify({ ...was, ...change })); } catch { return false; }
  window.dispatchEvent(new Event(CHANGED));
  if (change.hidden !== undefined && change.hidden !== was.hidden) invalidateSuggestions();
  return true;
}
/** Also when it is moved in another window of AWIW. */
export function watchStarPlace(watch: () => void) {
  const elsewhere = ({ key }: StorageEvent) => { if (key === null || key === starPreference) watch(); };
  window.addEventListener(CHANGED, watch); window.addEventListener('storage', elsewhere);
  return () => { window.removeEventListener(CHANGED, watch); window.removeEventListener('storage', elsewhere); };
}
