// Renaming without a window: the name on screen becomes a field where it stands. Enter or leaving the field keeps
// the new name, Esc leaves the old one. Returns false when the name is not on screen, so the caller can fall back.
/**
 * @param {HTMLElement|null} anchor
 * @param {{value?: string, label?: string, maxLength?: number, onKeep?: (value:string)=>void}} [options]
 */
export function renameInPlace(anchor, { value = '', label = '', maxLength = 160, onKeep } = {}) {
  if (!anchor || !anchor.getClientRects().length || anchor.previousElementSibling?.classList.contains('cwb-rename')) return false;
  const input = anchor.ownerDocument.createElement('input');
  input.className = 'cwb-rename';
  input.maxLength = maxLength;
  input.value = value;
  if (label) input.setAttribute('aria-label', label);
  anchor.style.display = 'none';
  anchor.before(input);
  input.focus();
  input.select();
  let done = false;
  const end = keep => {
    if (done) return;
    done = true;
    const next = input.value.trim().slice(0, maxLength);
    input.remove();
    anchor.style.removeProperty('display');
    if (keep && next && next !== value) onKeep?.(next);
  };
  input.addEventListener('keydown', event => {
    if (event.isComposing) return;
    if (event.key === 'Enter') { event.preventDefault(); end(true); }
    else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); end(false); }
  });
  input.addEventListener('blur', () => end(true));
  return true;
}
