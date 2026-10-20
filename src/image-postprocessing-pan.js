// View-only dragging. Capture before Konva so moving the view never drags the
// crop rectangle or an annotation, even when the pointer starts on its handle.
export function createImagePostprocessingPan({ getHost, panBy, zoomBy, canPan = () => false, onChange = () => {} } = {}) {
  let host = null, doc = null, win = null, enabled = false, space = false, drag = null;
  const canvasAt = target => target?.closest?.('.FIE_canvas-node');
  const isControl = target => {
    if (target?.closest?.('input,textarea,select,button')) return true;
    const editable = target?.closest?.('[contenteditable]');
    return Boolean(target?.isContentEditable || editable && editable.getAttribute('contenteditable')?.toLowerCase() !== 'false');
  };
  const consume = event => { event.preventDefault(); event.stopImmediatePropagation(); };
  function paint() {
    host?.classList.toggle('ipp-pan-mode', Boolean(canPan() && (enabled || space)));
    host?.classList.toggle('ipp-pan-dragging', Boolean(drag));
  }
  function stop() {
    const previous = drag; drag = null;
    if (previous) { try { previous.canvas.releasePointerCapture?.(previous.id); } catch { /* already released */ } }
    paint();
  }
  function clear() { stop(); space = false; paint(); }
  function down(event) {
    const canvas = canvasAt(event.target);
    if (!canvas || !host?.contains(canvas) || !canPan() || drag || !(event.button === 1 || event.button === 0 && (enabled || space))) return;
    consume(event);
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, canvas };
    try { canvas.setPointerCapture?.(event.pointerId); } catch { /* document listeners still finish the drag */ }
    paint();
  }
  function move(event) {
    if (!drag || event.pointerId !== drag.id) return;
    consume(event);
    if (!canPan()) { stop(); return; }
    const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
    drag.x = event.clientX; drag.y = event.clientY;
    if (dx || dy) panBy?.(dx, dy);
  }
  function up(event) { if (drag && event.pointerId === drag.id) { consume(event); stop(); } }
  function keyDown(event) {
    if (!(event.code === 'Space' || event.key === ' ') || isControl(event.target) || !canvasAt(event.target) || !canPan()) return;
    consume(event); space = true; paint();
  }
  function keyUp(event) {
    if (space && (event.code === 'Space' || event.key === ' ')) {
      // Focus can move into a form field while Space is held. End temporary
      // panning without stealing that field's keyboard event.
      if (!isControl(event.target)) consume(event);
      clear();
    }
  }
  function lost(event) { if (drag && event.pointerId === drag.id) stop(); }
  function auxiliary(event) { if (event.button === 1 && canvasAt(event.target) && canPan()) consume(event); }
  function wheel(event) {
    const canvas = canvasAt(event.target);
    if (!canvas || !host?.contains(canvas) || !canPan() || typeof zoomBy !== 'function' || !Number.isFinite(event.deltaY) || !event.deltaY) return;
    const rect = canvas.getBoundingClientRect();
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? rect.height || canvas.clientHeight || 1 : 1;
    // This takes over the native reducer, whose factor<1 offset clamp jumps.
    // Stage positions and pointer anchors are both CSS screen pixels.
    const exponent = Math.max(-4, Math.min(4, -event.deltaY * unit * .002));
    consume(event);
    zoomBy(Math.exp(exponent), { x: event.clientX - rect.left, y: event.clientY - rect.top });
  }
  function dispose() {
    clear(); enabled = false;
    host?.removeEventListener('pointerdown', down, true);
    host?.removeEventListener('keydown', keyDown, true);
    host?.removeEventListener('lostpointercapture', lost, true);
    host?.removeEventListener('auxclick', auxiliary, true);
    host?.removeEventListener('wheel', wheel, true);
    doc?.removeEventListener('pointermove', move, true);
    doc?.removeEventListener('pointerup', up, true);
    doc?.removeEventListener('pointercancel', up, true);
    doc?.removeEventListener('keyup', keyUp, true);
    win?.removeEventListener('blur', clear);
    host?.classList.remove('ipp-pan-mode', 'ipp-pan-dragging');
    host = doc = win = null;
  }
  function mount() {
    dispose(); host = getHost?.(); doc = host?.ownerDocument; win = doc?.defaultView;
    host?.addEventListener('pointerdown', down, true);
    host?.addEventListener('keydown', keyDown, true);
    host?.addEventListener('lostpointercapture', lost, true);
    host?.addEventListener('auxclick', auxiliary, true);
    host?.addEventListener('wheel', wheel, { capture: true, passive: false });
    doc?.addEventListener('pointermove', move, true);
    doc?.addEventListener('pointerup', up, true);
    doc?.addEventListener('pointercancel', up, true);
    doc?.addEventListener('keyup', keyUp, true);
    win?.addEventListener('blur', clear);
  }
  return {
    mount, dispose,
    refresh() { if (!canPan()) clear(); else paint(); },
    toggle() { if (!canPan()) return false; enabled = !enabled; stop(); paint(); onChange(enabled); return enabled; },
    get enabled() { return enabled; },
  };
}
