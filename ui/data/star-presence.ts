// Whether Remi is here at all. She thinks and speaks with the AI the person has connected; without one she does not come.
import { memoryData } from './reminique.js';

const KEY = 'awiw.star.here', CHANGED = 'awiw:star-here', HERE = 60_000, GONE = 10_000;
/** As it was the last time, until it is known again. */
let here = (() => { try { return localStorage.getItem(KEY) === 'yes'; } catch { return false; } })(), asked = 0, asking: Promise<boolean> | undefined;

export const starIsHere = () => here;
/** `watch` is called when she comes and when she goes. */
export function watchStarPresence(watch: () => void, signal: AbortSignal) { window.addEventListener(CHANGED, watch, { signal }); }

/** Asks who answers. An answer that does not come changes nothing. `force`: the sign-ins are looked at anew. */
export function meetStar(force = false) {
  return asking ||= (async () => {
    try {
      const { kind } = await memoryData.brain(force, AbortSignal.timeout(30_000)), now = kind === 'paid'; asked = Date.now(); if (now === here) return here;
      here = now; try { localStorage.setItem(KEY, now ? 'yes' : 'no'); } catch { /* Known for this visit. */ } window.dispatchEvent(new Event(CHANGED));
    } catch { /* Another time. */ } finally { asking = undefined; } return here;
  })();
}
/** Asked again when another page opens or the person is back at the window: that is how an AI gets connected, or lost. */
export function followStar(signal: AbortSignal) {
  const again = ({ type }: Event) => { if (!document.hidden && Date.now() - asked > (here ? HERE : GONE)) void meetStar(!here && type === 'focus'); };
  for (const type of ['hashchange', 'focus']) window.addEventListener(type, again, { signal }); void meetStar();
}
