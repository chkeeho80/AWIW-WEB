// "More as you scroll": calls onEnd when a scrolling box comes within `margin` px of its end (Civitai Search 700 px, the old
// search screen's measure; Curate's wall 500 px). Checked on every scroll and whenever the screen asks (after a page
// arrives, or after a filter shortened the list), because a box that does not scroll yet never sends a scroll event.
export function watchEnd(scroller: HTMLElement, { margin, onEnd }: { margin: number; onEnd: () => void }) {
  const check = () => { if (scroller.isConnected && scroller.scrollTop + scroller.clientHeight > scroller.scrollHeight - margin) onEnd(); };
  scroller.addEventListener('scroll', check, { passive: true });
  return { check, stop: () => scroller.removeEventListener('scroll', check) };
}
