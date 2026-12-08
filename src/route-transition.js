// Moving between pages is one continuous change instead of a cut.
// - Leaving Home goes into the universe: Home grows past the viewer and the page comes up from the depth.
// - Coming back to Home pulls away: the page falls back and Home settles in from close.
// - Between sections the old page steps back and the new one steps forward.
// - Between pages of one section the two simply cross.
// The sidebar stays still while its current mark glides to the new place.
// Nothing runs when AWIW's "Reduce motion" is on or the browser cannot do it; the page then changes at once.
import { isMotionReduced } from './motion.js';

export function routeMotionKind(from = '', to = '') {
  if (!from || !to || from === to) return '';
  const [fromSection] = from.split('/'), [toSection] = to.split('/');
  if (fromSection === toSection) return 'leaf';
  if (fromSection === 'home') return 'dive';
  if (toSection === 'home') return 'surface';
  return 'section';
}

export function createRouteTransition({ doc = globalThis.document, reduced = () => isMotionReduced(doc), settleMs = 40 } = {}) {
  const root = doc?.documentElement;
  let token = 0;
  // Pages that are already loaded paint within a frame or two: give them that long so the
  // incoming picture is the page itself. A page still loading appears as it arrives.
  // (Timers, not animation frames: frames do not run while the browser holds the old picture.)
  const settle = () => new Promise(resolve => {
    const started = Date.now();
    const look = () => {
      if (!doc.querySelector('#workspace-content [aria-busy="true"]') || Date.now() - started >= settleMs) { resolve(undefined); return; }
      setTimeout(look, 12);
    };
    setTimeout(look, 12);
  });
  function run(kind, update) {
    if (!kind || !root || typeof doc.startViewTransition !== 'function' || reduced() || doc.visibilityState === 'hidden') { update(); return; }
    const mine = ++token;
    root.dataset.routeMotion = kind;
    let transition;
    try { transition = doc.startViewTransition(async () => { update(); await settle(); }); }
    catch { delete root.dataset.routeMotion; update(); return; }
    const done = () => { if (mine === token) delete root.dataset.routeMotion; };
    transition.finished.then(done, done);
    transition.ready?.catch(() => {});
    transition.updateCallbackDone?.catch(() => {});
  }
  return { run };
}
