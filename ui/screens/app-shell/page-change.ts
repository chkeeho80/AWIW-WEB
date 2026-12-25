// Moving between pages is one continuous change instead of a cut (page.css draws it).
// dive: leaving Home goes into the universe, Home grows past the viewer. surface: coming back pulls away from the page.
// section: the old page steps back and the new one steps forward. leaf: pages of one section simply cross.
// The menu stays still while its light glides. With "Reduce motion" on, the page changes at once.
import { motionReduced } from '../../parts/base.ts';

export function changeKind(from: string, to: string) {
  if (!from || from === to) return '';
  const [left] = from.split('/'), [entered] = to.split('/');
  // The settings names stay where they are while an item opens beside them.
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

// The change happens a moment after it is asked for, once the browser has its picture of the old page. One asked for meanwhile
// is where the person wants to be: the one before it no longer happens, or it would come last and put its page over that one.
let latest = 0, running: ViewTransition | undefined;
export function changePage(kind: string, change: () => void) {
  const mine = ++latest;
  if (!kind || motionReduced() || document.hidden || !document.startViewTransition) { change(); return; }
  const root = document.documentElement;
  root.dataset.routeMotion = kind;
  const moving = running = document.startViewTransition(async () => { if (mine === latest) { change(); await drawn(); } });
  const done = () => { if (moving === running) delete root.dataset.routeMotion; };
  moving.finished.then(done, done);
  // Skipped by a newer change: the page that one asks for is shown.
  moving.ready.catch(() => {}); moving.updateCallbackDone.catch(() => {});
}
