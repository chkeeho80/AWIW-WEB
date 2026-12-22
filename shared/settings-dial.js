const clamp = (value, min, max) => Math.min(Number.isFinite(max) ? max : Infinity, Math.max(Number.isFinite(min) ? min : -Infinity, value));
const decimals = step => (String(step).split('.')[1] || '').length;

/**
 * A large value that changes when dragged sideways; a ruler shows under it while it moves.
 * Click it to type a value. Arrow keys step it.
 * options: label, unit, value, min, max, step, stops (fixed values to snap to), format, pxPerStep,
 *          readonly, note (short line shown when read-only), title, onInput(value) while dragging, onCommit(value, source) when let go.
 *          commitOnRelease keeps drag previews local and discards them on pointer cancellation.
 */
export function createDial(options) {
  let o = { unit: '', step: 1, pxPerStep: 9, format: value => String(value), ...options };
  const root = document.createElement('div');
  root.className = 'sd-dial';
  root.tabIndex = 0;
  root.setAttribute('role', 'slider');
  root.innerHTML = '<small class="sd-dial-label"></small><b class="sd-dial-value"><span></span><em></em></b><div class="sd-ruler" aria-hidden="true"><div class="sd-ruler-track"></div><i class="sd-ruler-needle"></i></div>';
  const label = root.querySelector('.sd-dial-label'), number = root.querySelector('.sd-dial-value span'), unit = root.querySelector('.sd-dial-value em');
  const track = root.querySelector('.sd-ruler-track');
  let value = Number(o.value), rulerKey = '', drag = null, editing = null;

  const stops = () => Array.isArray(o.stops) && o.stops.length ? o.stops.filter(stop => stop >= (o.min ?? -Infinity) && stop <= (o.max ?? Infinity)) : null;
  const tickGap = () => o.pxPerStep;
  function snap(next) {
    const list = stops();
    if (list) return list.reduce((best, stop) => Math.abs(stop - next) < Math.abs(best - next) ? stop : best, list[0]);
    // Round values (5.2, not 5.17 + 0.1): the grid starts at zero; the ends of the range stay reachable.
    const step = Number(o.step) || 1;
    return clamp(Number((Math.round(next / step) * step).toFixed(decimals(step))), o.min, o.max);
  }
  // Ruler offset: the needle sits in the middle, the track slides under it.
  function offsetFor(current) {
    const list = stops();
    if (list) { const at = list.findIndex(stop => stop >= current); return (at < 0 ? list.length - 1 : at) * tickGap() * 3; }
    return ((current - (o.min ?? 0)) / (Number(o.step) || 1)) * tickGap();
  }
  function paintRuler() {
    const list = stops(), key = JSON.stringify([o.min, o.max, o.step, list]);
    if (key !== rulerKey) {
      rulerKey = key;
      let html = '';
      if (list) list.forEach((stop, index) => { html += `<i class="is-major" style="left:${index * tickGap() * 3}px"></i><em style="left:${index * tickGap() * 3}px">${o.format(stop)}</em>`; });
      else if (Number.isFinite(o.min) && Number.isFinite(o.max)) {
        const step = Number(o.step) || 1, count = Math.min(400, Math.round((o.max - o.min) / step));
        const every = Math.max(1, Math.round(count / 12 / 5) * 5) || 5;
        // Ticks sit on round values (5.2, 5.3 … with labels on whole seconds), even when the minimum is not round.
        const first = Math.ceil(o.min / step - 1e-6);
        for (let n = first; n * step <= o.max + 1e-9 && n - first <= count; n++) {
          const tickValue = Number((n * step).toFixed(decimals(step))), left = ((tickValue - o.min) / step) * tickGap();
          const major = n % every === 0;
          html += `<i class="${major ? 'is-major' : ''}" style="left:${left}px"></i>`;
          if (major) html += `<em style="left:${left}px">${o.format(tickValue)}</em>`;
        }
      }
      track.innerHTML = html;
    }
    track.style.transform = `translateX(${-offsetFor(value)}px)`;
  }
  function paint() {
    label.textContent = o.label || '';
    if (!editing) number.textContent = Number.isFinite(value) ? o.format(value) : '—';
    unit.textContent = o.unit || '';
    root.classList.toggle('is-readonly', Boolean(o.readonly));
    root.title = o.title || '';
    root.dataset.note = o.readonly ? (o.note || '') : '';
    root.setAttribute('aria-label', o.label || '');
    root.setAttribute('aria-valuenow', String(value));
    root.setAttribute('aria-valuetext', `${Number.isFinite(value) ? o.format(value) : ''}${o.unit ? ' ' + o.unit : ''}`);
    if (Number.isFinite(o.min)) root.setAttribute('aria-valuemin', String(o.min)); else root.removeAttribute('aria-valuemin');
    if (Number.isFinite(o.max)) root.setAttribute('aria-valuemax', String(o.max)); else root.removeAttribute('aria-valuemax');
    root.setAttribute('aria-readonly', String(Boolean(o.readonly)));
    paintRuler();
  }
  // A typed value is passed on as typed (within range): the page decides what the model can take.
  function move(next, commit, exact = false, source) {
    next = exact && !stops() ? clamp(next, o.min, o.max) : snap(next);
    const changed = next !== value;
    if (changed) { value = next; paint(); if (!o.commitOnRelease) o.onInput?.(value); }
    if (commit) o.onCommit?.(value, changed ? source : undefined);
  }
  function stepBy(direction, event) {
    const large = event.shiftKey || event.key === 'PageUp' || event.key === 'PageDown';
    const list = stops();
    if (list) { const at = list.indexOf(snap(value)); move(list[clamp(at + direction * (large ? 2 : 1), 0, list.length - 1)], true, false, event); return; }
    const step = Number(o.step) || 1, count = large ? 10 : 1, at = value / step;
    move((direction > 0 ? Math.floor(at + 1e-6) + count : Math.ceil(at - 1e-6) - count) * step, true, false, event);
  }

  root.addEventListener('pointerdown', event => {
    if (o.readonly || editing || event.button !== 0) return;
    drag = { x: event.clientX, start: value, moved: false, pointer: event.pointerId, direct: event.isTrusted };
    root.setPointerCapture(event.pointerId);
  });
  root.addEventListener('pointermove', event => {
    if (!drag || event.pointerId !== drag.pointer) return;
    drag.direct &&= event.isTrusted;
    const dx = event.clientX - drag.x;
    if (!drag.moved && Math.abs(dx) < 4) return;
    if (!drag.moved) { drag.moved = true; root.classList.add('is-dragging'); }
    const list = stops();
    // Dragging right moves the ruler left: larger values come in from the right, as on a camera dial.
    if (list) { const from = list.indexOf(snap(drag.start)); move(list[clamp(from + Math.round(dx / (tickGap() * 3)), 0, list.length - 1)], false); }
    else move(drag.start + Math.round(dx / tickGap()) * (Number(o.step) || 1), false);
  });
  const end = event => {
    if (!drag || event.pointerId !== drag.pointer) return;
    const { moved, direct, start } = drag; drag = null;
    root.classList.remove('is-dragging');
    if (moved && o.commitOnRelease && event.type === 'pointercancel') { value = start; paint(); return; }
    if (moved) o.onCommit?.(value, direct && event.type === 'pointerup' && value !== start ? event : undefined);
    else if (event.type === 'pointerup') edit();
  };
  root.addEventListener('pointerup', end);
  root.addEventListener('pointercancel', end);
  root.addEventListener('keydown', event => {
    if (o.readonly || editing || drag) return;
    if (['ArrowRight', 'ArrowUp', 'PageUp'].includes(event.key)) { event.preventDefault(); stepBy(1, event); }
    else if (['ArrowLeft', 'ArrowDown', 'PageDown'].includes(event.key)) { event.preventDefault(); stepBy(-1, event); }
    else if (event.key === 'Enter') { event.preventDefault(); edit(); }
  });
  // Typing a value: the number turns into a field in place.
  function edit() {
    if (o.readonly || editing) return;
    const input = document.createElement('input');
    input.type = 'number'; input.className = 'sd-dial-input'; input.value = String(value);
    if (Number.isFinite(o.min)) input.min = String(o.min);
    if (Number.isFinite(o.max)) input.max = String(o.max);
    input.step = stops() ? 'any' : String(o.step || 'any');
    input.setAttribute('aria-label', o.label || '');
    editing = input; number.replaceChildren(input); input.focus(); input.select();
    // A blur may also be caused by a repaint. Require an actual edit of
    // this value, not just a focus change or a scripted assignment.
    let typedValue;
    input.addEventListener('input', event => { typedValue = event.isTrusted ? input.valueAsNumber : undefined; });
    const finish = (save, event) => {
      if (editing !== input) return;
      editing = null;
      const typed = input.valueAsNumber;
      const direct = typed === typedValue && !input.validity.rangeUnderflow && !input.validity.rangeOverflow;
      if (save && Number.isFinite(typed)) move(typed, true, true, direct ? event : undefined); else paint();
      number.textContent = o.format(value); root.focus({ preventScroll: true });
    };
    input.addEventListener('keydown', event => { event.stopPropagation(); if (event.key === 'Enter') { event.preventDefault(); finish(true, event); } if (event.key === 'Escape') { event.preventDefault(); finish(false); } });
    input.addEventListener('blur', event => finish(true, event));
    input.addEventListener('pointerdown', event => event.stopPropagation());
  }

  paint();
  return {
    element: root,
    // Page values come back after the form applies them (a model may round the length, for example).
    update(next = {}) { o = { ...o, ...next }; if (!drag && !editing && 'value' in next) value = Number(next.value); paint(); },
    get value() { return value; },
  };
}
