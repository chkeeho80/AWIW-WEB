// The window (modal dialog) in front, wherever a screen drew it. Everything behind such a window is inert, so what the
// middle of the page answers to lies inside it. Opening one moves the focus, which is heard inside every shadow root the
// focus has been in. A window can also go with its screen, or open while the app is not the active program, without a word:
// so it is looked for again and again while one is open, and while the one who asked wants it.
// Reminique's star hides by the mark this leaves on the page (ui/screens/app-shell/page.css).
let front: HTMLDialogElement | null = null, tell = () => {}, wanted = false, soon = 0, again = 0;

export const windowInFront = () => front;
/** Told at every look: what follows the window follows the page around it as well. */
export const onWindowInFront = (listener: () => void) => { tell = listener; };
/** Looks at once, and goes on looking for as long as it is wanted. */
export function lookForWindow(on: boolean) { wanted = on; look(); }

function find() {
  const x = innerWidth / 2, y = innerHeight / 2;
  let hit = document.elementFromPoint(x, y);
  for (let inner = hit?.shadowRoot?.elementFromPoint(x, y); inner && inner !== hit; inner = inner.shadowRoot?.elementFromPoint(x, y)) hit = inner;
  for (let node: Node | null = hit; node; node = (node as Element).assignedSlot ?? node.parentNode ?? (node as ShadowRoot).host ?? null)
    if (node instanceof HTMLDialogElement && node.matches(':modal')) return node;
  return null;
}
function look() {
  clearTimeout(soon); soon = 0;
  const found = find();
  if (found !== front) { front = found; document.body.toggleAttribute('data-shadow-modal', !!front); }
  tell();
  clearTimeout(again);
  if (front || wanted) again = window.setTimeout(look, 250);
}
function heard(event: Event) {
  for (const node of event.composedPath()) if (node instanceof ShadowRoot) node.addEventListener('focusin', heard, true);
  soon ||= window.setTimeout(look);
}
document.addEventListener('focusin', heard, true);
window.addEventListener('focus', heard);
