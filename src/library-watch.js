// Keeps a Library screen's list current while it is open (Videos, Music & voice). Every few seconds the count and the
// newest item are read (one item, not the list); when they moved, the screen reads its list again where it stands.
// While the screen is busy (something open, choosing, finding) the reload waits until it is free.
export function watchLibraryList({ ask, query, busy, changed, every = 5000 }) {
  let stamp = '', asked = '', timer = 0, stopped = false, late = false;
  async function tick() {
    timer = 0; if (stopped) return;
    try {
      if (!document.hidden) {
        const params = new URLSearchParams({ ...query(), limit: 1, offset: 0 }).toString(), read = await ask('/api/gallery/images?' + params); if (stopped) return;
        const now = [read.total, read.items?.[0]?.id || '', read.items?.[0]?.modified || ''].join('|');
        // A different choice of what to show is the screen's own reload, not a change to the library.
        if (params !== asked) { asked = params; stamp = now; late = false; } else if (now !== stamp) { stamp = now; late = true; }
        if (late && !busy()) { late = false; changed(); }
      }
    } catch { /* the next look tries again */ }
    if (!stopped) timer = setTimeout(tick, every);
  }
  timer = setTimeout(tick, 0);
  return { stop() { stopped = true; clearTimeout(timer); } };
}
