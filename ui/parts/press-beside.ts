// A press beside what is open closes it, everywhere in the app by the same rule. A window (modal dialog) is asked to close exactly as
// Esc asks it, so one that is busy or asks first goes on doing so. What fills the page without being a window says where it is blank.
// The press must begin and end beside it (words marked with the pointer may end outside) and is no drag, a second press of a double click is no press
// beside what the first one opened, and an open menu goes first, alone. Words typed into a window's fields and not yet kept hold it open.
import { motionReduced } from './base.ts';
import { windowInFront } from './open-window.ts';

const WORDS = 'textarea, [contenteditable], input:not([type]), input:is([type=text], [type=url], [type=email], [type=password])';
type Field = HTMLInputElement | HTMLTextAreaElement;
const wordsOf = (field: HTMLElement) => field.isContentEditable ? field.textContent || '' : (field as Field).value;

function menuOpen(root: ParentNode): boolean {
  return Boolean(root.querySelector(':popover-open')) || [...root.querySelectorAll('*')].some(element => element.shadowRoot && menuOpen(element.shadowRoot));
}
/** Whether a pointer event lies in the empty room beside a picture shown whole in a larger frame. */
export function besidePicture(event: MouseEvent, picture: HTMLImageElement) {
  const box = picture.getBoundingClientRect(), fit = Math.min(box.width / picture.naturalWidth, box.height / picture.naturalHeight);
  return Math.abs(event.clientX - box.x - box.width / 2) > picture.naturalWidth * fit / 2 || Math.abs(event.clientY - box.y - box.height / 2) > picture.naturalHeight * fit / 2;
}

/** For what fills the page without being a window. `blank`: the press lies beside what it shows; while `held` it stays open. */
export function closeBeside(part: HTMLElement, close: () => void, blank = (event: MouseEvent) => event.composedPath()[0] === part, held = () => false) {
  let begun: PointerEvent | null = null;
  part.addEventListener('pointerdown', event => { begun = event.button === 0 && blank(event) && !held() && !menuOpen(part.shadowRoot || part) ? event : null; }, true);
  part.addEventListener('click', event => { if (begun && event.detail < 2 && Math.hypot(event.clientX - begun.clientX, event.clientY - begun.clientY) < 6 && blank(event)) close(); begun = null; });
}

/** The words each window's fields held before they were typed in. */
const before = new Map<HTMLDialogElement, Map<HTMLElement, string>>();
function typing(event: Event) {
  const path = event.composedPath(), field = path[0], dialog = path.find((node): node is HTMLDialogElement => node instanceof HTMLDialogElement);
  if (!dialog || !(field instanceof HTMLElement) || !field.matches(WORDS)) return;
  let fields = before.get(dialog);
  if (!fields) { before.set(dialog, fields = new Map()); dialog.addEventListener('close', () => before.delete(dialog), { once: true }); }
  if (!fields.has(field)) fields.set(field, wordsOf(field));
}
/** The window a press lies beside, if it does. */
function beside(event: MouseEvent) {
  const at = event.composedPath()[0];
  if (at === document.documentElement || at === document.body) return windowInFront();
  if (!(at instanceof HTMLDialogElement) || !at.matches(':modal')) return null;
  const { left, top, right, bottom } = at.getBoundingClientRect(), { clientX: x, clientY: y } = event;
  // (A window as large as the page is its own backdrop.)
  return x < left || x > right || y < top || y > bottom || right >= innerWidth - 1 && bottom >= innerHeight - 1 && top <= 1 ? at : null;
}
function ask(dialog: HTMLDialogElement) {
  const typed = [...before.get(dialog) || []].find(([field, words]) => field.isConnected && wordsOf(field) !== words)?.[0];
  if (!typed) { dialog.requestClose(); return; }
  typed.focus();
  if (!motionReduced()) dialog.animate({ translate: ['0', '-7px', '6px', '-3px', '0'] }, { duration: 260, easing: 'ease-out' });
}
/** Once, by the app's shell: every window of the app, also those opened later. */
export function closeWindowsBeside() {
  let begun: HTMLDialogElement | null = null;
  addEventListener('beforeinput', typing, true);
  addEventListener('pointerdown', event => { const dialog = event.button === 0 ? beside(event) : null; begun = dialog && !menuOpen(dialog) ? dialog : null; }, true);
  addEventListener('click', event => { if (begun?.open && event.detail < 2 && beside(event) === begun) ask(begun); begun = null; }, true);
}
