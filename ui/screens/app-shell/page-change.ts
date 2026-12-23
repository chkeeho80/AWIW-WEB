// Moving between pages is one continuous change instead of a cut (page.css draws it).
// dive: leaving Home goes into the universe, Home grows past the viewer. surface: coming back pulls away from the page.
// section: the old page steps back and the new one steps forward. leaf: pages of one section simply cross.
// The menu stays still while its light glides. With "Reduce motion" on, the page changes at once.
import { motionReduced } from '../../parts/base.ts';

export function changeKind(from: string, to: string) {
  if (!from || from === to) return '';
  const [left] = from.split('/'), [entered] = to.split('/');
  // The settings globe keeps turning between its leaves.
  if (left === entered) return left === 'settings' ? '' : 'leaf';
  return left === 'home' ? 'dive' : entered === 'home' ? 'surface' : 'section';
}

// A page loaded before paints within a frame or two: it gets that long, so that the incoming picture is the page itself.
// (Timers, not animation frames: frames do not run while the browser holds the old picture.)
async function drawn() {
  const until = Date.now() + 40;
  do await new Promise(resolve => setTimeout(resolve, 12));
  while (document.querySelector('#workspace-content [aria-busy="true"]') && Date.now() < until);
}

let latest = 0;
export function changePage(kind: string, change: () => void) {
  if (!kind || motionReduced() || document.hidden || !document.startViewTransition) { change(); return; }
  const mine = ++latest, root = document.documentElement;
  root.dataset.routeMotion = kind;
  const done = () => { if (mine === latest) delete root.dataset.routeMotion; };
  const moving = document.startViewTransition(async () => { change(); await drawn(); });
  moving.finished.then(done, done);
  // Skipped by a newer change: the page itself has changed all the same.
  moving.ready.catch(() => {}); moving.updateCallbackDone.catch(() => {});
}
