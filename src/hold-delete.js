import { getLocale } from './i18n.js';

// Deleting without a window: the delete word is held down, and while it is held the thing itself starts to leave
// (each screen styles its own exit from the --hold value, 0 to 1). Letting go early brings it back.
// When the hold completes the thing is gone from view at once, and one line at the bottom offers to bring it back
// for a few seconds; only after that is the file really sent to the Recycle Bin.

const L = (ko, en) => String(getLocale() || '').startsWith('ko') ? ko : en;
const CSS = `
[data-hold-delete]{position:relative;touch-action:none;background-image:linear-gradient(90deg,rgba(255,122,100,.3) calc(var(--hold,0)*100%),transparent 0)!important;background-repeat:no-repeat!important}
[data-hold-delete].is-holding{color:#ffb4a6!important}
.hold-line{position:fixed;z-index:2147483000;left:50%;bottom:76px;transform:translate(-50%,10px);display:flex;align-items:center;gap:14px;padding:10px 18px;border-radius:20px;background:rgba(14,14,16,.82);backdrop-filter:blur(14px);color:#d8d8d3;font-size:13px;line-height:1.4;opacity:0;pointer-events:none;transition:opacity .3s,transform .35s cubic-bezier(.22,1,.36,1);max-width:min(720px,calc(100vw - 48px))}
.hold-line.is-on{opacity:1;transform:translate(-50%,0);pointer-events:auto}
.hold-line span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.hold-line button{all:unset;cursor:pointer;flex:none;color:var(--accent,#d7f25c);font-weight:650}
.hold-line button:focus-visible{outline:2px solid currentColor;outline-offset:3px;border-radius:4px}
.hold-line.is-error{color:#ffb4a6}
@media (prefers-reduced-motion:reduce){.hold-line{transition:none}}
`;

function ready(doc) {
  if (doc.getElementById('hold-delete-style')) return;
  const style = doc.createElement('style'); style.id = 'hold-delete-style'; style.textContent = CSS; doc.head.append(style);
}

/** One quiet line at the bottom of the window (not a box to answer): what happened, and at most one thing to do about it. */
export function holdLine(doc = document) {
  ready(doc);
  let line = doc.querySelector('.hold-line');
  if (!line) { line = doc.createElement('div'); line.className = 'hold-line'; line.setAttribute('role', 'status'); doc.body.append(line); }
  let timer = line._timer || 0;
  function hide() { clearTimeout(line._timer); line.classList.remove('is-on'); }
  function show(text, { label = '', action = null, ms = 4000, error = false } = {}) {
    clearTimeout(line._timer); line.textContent = ''; line.classList.toggle('is-error', error);
    const span = doc.createElement('span'); span.textContent = text; line.append(span);
    if (label && action) { const button = doc.createElement('button'); button.type = 'button'; button.textContent = label; button.addEventListener('click', () => { hide(); action(); }); line.append(button); }
    line.classList.add('is-on'); line._timer = timer = setTimeout(hide, ms);
  }
  return { show, hide };
}

/**
 * Makes every button matching `selector` under root a hold-to-delete button.
 * target(button) → the element that leaves while the button is held (it gets --hold and .is-holding too).
 * onDone(button, target) is called once when the hold completes. A short press only explains.
 * onProgress(p, button) follows the hold from 0 to 1 and back (for things CSS cannot reach, such as a sound's volume).
 */
export function bindHoldDelete(root, { signal, selector, target = () => null, onDone, onProgress, duration = 650 } = {}) {
  const doc = root.ownerDocument, win = doc.defaultView; ready(doc);
  let run = null;
  const paint = () => { for (const el of run.els) el.style.setProperty('--hold', run.p.toFixed(3)); onProgress?.(run.p, run.button); };
  function step(now) {
    if (!run) return;
    run.p = Math.max(0, Math.min(1, run.p + run.dir * (now - run.last) / (run.dir > 0 ? duration : 220))); run.last = now; paint();
    if (run.p >= 1) { const { button, goal, els } = run; run = null; for (const el of els) el.classList.remove('is-holding'); button.style.removeProperty('--hold'); onDone?.(button, goal); return; }
    if (run.p <= 0 && run.dir < 0) { for (const el of run.els) { el.classList.remove('is-holding'); el.style.removeProperty('--hold'); } run = null; return; }
    run.frame = win.requestAnimationFrame(step);
  }
  function start(button) {
    if (run || button.disabled) return;
    const goal = target(button), els = [button, goal].filter(Boolean);
    run = { button, goal, els, p: 0, dir: 1, last: win.performance.now(), frame: 0 };
    for (const el of els) el.classList.add('is-holding');
    run.frame = win.requestAnimationFrame(step);
  }
  function stop() {
    if (!run || run.dir < 0) return;
    if (run.p < .4) holdLine(doc).show(L('꾹 누르고 있으면 지워져요', 'Keep holding to delete'), { ms: 2200 });
    run.dir = -1;
  }
  const find = event => event.target.closest?.(selector);
  const options = { signal }, capture = { signal, capture: true };
  root.addEventListener('pointerdown', event => { const button = find(event); if (!button || event.button) return; event.preventDefault(); try { button.setPointerCapture(event.pointerId); } catch { /* not capturable */ } start(button); }, options);
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) root.addEventListener(name, event => { if (run && find(event) === run.button) stop(); }, options);
  root.addEventListener('keydown', event => { const button = find(event); if (!button || event.repeat && run) { if (button && (event.key === 'Enter' || event.key === ' ')) event.preventDefault(); return; } if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); start(button); } }, options);
  root.addEventListener('keyup', event => { if (run && find(event) === run.button) stop(); }, options);
  root.addEventListener('blur', () => stop(), capture);
  // The press itself does nothing: only a completed hold deletes.
  root.addEventListener('click', event => { if (find(event)) { event.preventDefault(); event.stopPropagation(); } }, capture);
  return { cancel() { if (run) { win.cancelAnimationFrame(run.frame); for (const el of run.els) { el.classList.remove('is-holding'); el.style.removeProperty('--hold'); } run = null; } } };
}

/**
 * Things that have left the screen but are not deleted yet. add() shows the line with Undo; after `wait` the
 * commit runs. flush() commits everything now (leaving the screen, closing the window).
 */
export function createHeldDeletes({ doc = document, wait = 6000 } = {}) {
  const pending = new Set(), line = holdLine(doc);
  async function settle(entry) {
    if (!pending.delete(entry)) return; clearTimeout(entry.timer);
    try { await entry.commit(); }
    catch (error) { entry.undo?.(); line.show(L('지우지 못했어요: ', 'Could not delete: ') + (error?.message || ''), { error: true, ms: 7000 }); }
  }
  function add({ name, commit, undo }) {
    const entry = { commit, undo, timer: 0 }; pending.add(entry);
    entry.timer = setTimeout(() => void settle(entry), wait);
    line.show(L(`‘${name}’ 지웠어요 · 휴지통으로 가요`, `Deleted ‘${name}’ · going to the Recycle Bin`), { label: L('되돌리기', 'Undo'), ms: wait, action: () => { if (!pending.delete(entry)) return; clearTimeout(entry.timer); undo?.(); } });
    return entry;
  }
  const flush = () => Promise.all([...pending].map(settle));
  doc.defaultView?.addEventListener('pagehide', () => { void flush(); });
  return { add, flush, get size() { return pending.size; } };
}
