// What the star does while nobody needs the computer: it looks at a new work, dreams, wonders, finds two that are alike. All on this PC,
// one thing at a time, and it stops as soon as somebody touches anything.
import { getLocale } from '../../../shared/i18n.js';
import { memoryData } from '../../data/reminique.js';

/** Hands off this long; then once more every half hour. */
const IDLE = 180_000, AGAIN = 1_800_000, SHOWN = 1500;

/** Something is on that would be disturbed, or that somebody listens to. */
const taken = () => document.hidden || Boolean(document.fullscreenElement) || Boolean(document.querySelector('dialog[open]'))
  || [...document.querySelectorAll<HTMLMediaElement>('video, audio')].some(media => !media.paused && !media.muted);

/** `dreaming` is told when it is lost in it, and when it is back. */
export function whileIdle(dreaming: (on: boolean) => void, signal: AbortSignal) {
  let timer = 0, running: AbortController | undefined;
  const begin = async () => {
    if (!taken()) {
      const { signal: on } = running = new AbortController(), shown = window.setTimeout(() => dreaming(true), SHOWN);
      try { await memoryData.quietTime({ language: getLocale() === 'ko' ? 'ko' : 'en' }, on); } catch { /* Another time. */ }
      clearTimeout(shown); dreaming(false); if (on.aborted) return; running = undefined;
    }
    timer = window.setTimeout(() => void begin(), AGAIN);
  };
  const touched = () => { running?.abort(); running = undefined; clearTimeout(timer); timer = window.setTimeout(() => void begin(), IDLE); };
  for (const type of ['pointerdown', 'keydown', 'wheel', 'input']) window.addEventListener(type, touched, { capture: true, passive: true, signal });
  window.addEventListener('pagehide', () => running?.abort(), { signal });
  signal.addEventListener('abort', () => { clearTimeout(timer); running?.abort(); });
  touched();
}
