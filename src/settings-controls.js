// Shared parts for the Create settings deck (create-settings-deck.css).
// Each page builds its own deck from these: a value you drag sideways (dial), shape tiles, an on/off switch.
// They never hold settings themselves: every change goes to the page's own form field, which keeps saving,
// validation and the AI tools exactly as they were.

const clamp = (value, min, max) => Math.min(Number.isFinite(max) ? max : Infinity, Math.max(Number.isFinite(min) ? min : -Infinity, value));
const decimals = step => (String(step).split('.')[1] || '').length;

/**
 * A large value that changes when dragged sideways; a ruler shows under it while it moves.
 * Click it to type a value. Arrow keys step it.
 * options: label, unit, value, min, max, step, stops (fixed values to snap to), format, pxPerStep,
 *          readonly, note (short line shown when read-only), title, onInput(value) while dragging, onCommit(value) when let go.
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
    const step = Number(o.step) || 1, base = Number.isFinite(o.min) ? o.min : 0;
    return Number(clamp(base + Math.round((next - base) / step) * step, o.min, o.max).toFixed(decimals(step)));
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
  function move(next, commit, exact = false) {
    next = exact && !stops() ? clamp(next, o.min, o.max) : snap(next);
    if (next !== value) { value = next; paint(); o.onInput?.(value); }
    if (commit) o.onCommit?.(value);
  }
  function stepBy(direction, large) {
    const list = stops();
    if (list) { const at = list.indexOf(snap(value)); move(list[clamp(at + direction * (large ? 2 : 1), 0, list.length - 1)], true); return; }
    move(value + direction * (Number(o.step) || 1) * (large ? 10 : 1), true);
  }

  root.addEventListener('pointerdown', event => {
    if (o.readonly || editing || event.button !== 0) return;
    drag = { x: event.clientX, start: value, moved: false, pointer: event.pointerId };
    root.setPointerCapture(event.pointerId);
  });
  root.addEventListener('pointermove', event => {
    if (!drag || event.pointerId !== drag.pointer) return;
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
    const moved = drag.moved; drag = null;
    root.classList.remove('is-dragging');
    if (moved) o.onCommit?.(value); else if (event.type === 'pointerup') edit();
  };
  root.addEventListener('pointerup', end);
  root.addEventListener('pointercancel', end);
  root.addEventListener('keydown', event => {
    if (o.readonly || editing) return;
    if (event.key === 'ArrowRight' || event.key === 'ArrowUp') { event.preventDefault(); stepBy(1, event.shiftKey); }
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') { event.preventDefault(); stepBy(-1, event.shiftKey); }
    else if (event.key === 'PageUp') { event.preventDefault(); stepBy(1, true); }
    else if (event.key === 'PageDown') { event.preventDefault(); stepBy(-1, true); }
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
    const finish = save => {
      if (editing !== input) return;
      editing = null;
      const typed = input.valueAsNumber;
      if (save && Number.isFinite(typed)) move(typed, true, true); else paint();
      number.textContent = o.format(value); root.focus({ preventScroll: true });
    };
    input.addEventListener('keydown', event => { event.stopPropagation(); if (event.key === 'Enter') { event.preventDefault(); finish(true); } if (event.key === 'Escape') { event.preventDefault(); finish(false); } });
    input.addEventListener('blur', () => finish(true));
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

/** Shape tiles: each choice drawn as its own outline. options: label, choices [{value,label,w,h,title}], value, onChange. */
export function createShapeTiles(options) {
  let o = { ...options };
  const root = document.createElement('div');
  root.className = 'sd-shapes';
  root.setAttribute('role', 'radiogroup');
  root.addEventListener('click', event => {
    const tile = event.target.closest('[data-sd-shape]');
    if (!tile || tile.disabled || tile.getAttribute('aria-checked') === 'true') return;
    o.onChange?.(tile.dataset.sdShape);
  });
  function paint() {
    root.setAttribute('aria-label', o.label || '');
    root.innerHTML = `<small class="sd-dial-label">${escapeText(o.label || '')}</small><div class="sd-shapes-row">${(o.choices || []).map(choice => {
      const on = choice.value === o.value;
      return `<button type="button" class="sd-shape${on ? ' is-on' : ''}" role="radio" aria-checked="${on}" data-sd-shape="${escapeText(choice.value)}" title="${escapeText(choice.title || choice.label)}"><s style="width:${choice.w}px;height:${choice.h}px"></s><span>${escapeText(choice.label)}</span></button>`;
    }).join('')}</div>`;
  }
  paint();
  return { element: root, update(next = {}) { const before = JSON.stringify(o.choices) + o.value + o.label; o = { ...o, ...next }; if (JSON.stringify(o.choices) + o.value + o.label !== before) paint(); } };
}

/** An on/off switch with a large state word, in the same row as the dials. */
export function createSwitchDial(options) {
  let o = { ...options };
  const root = document.createElement('button');
  root.type = 'button';
  root.className = 'sd-switch';
  root.setAttribute('role', 'switch');
  root.innerHTML = '<small class="sd-dial-label"></small><b><i class="sd-switch-knob" aria-hidden="true"></i><span></span></b>';
  root.addEventListener('click', () => { if (!o.disabled) o.onChange?.(!o.on); });
  function paint() {
    root.querySelector('small').textContent = o.label || '';
    root.querySelector('b span').textContent = o.on ? o.onText : o.offText;
    root.setAttribute('aria-checked', String(Boolean(o.on)));
    root.setAttribute('aria-label', o.label || '');
    root.disabled = Boolean(o.disabled);
    root.title = o.title || '';
  }
  paint();
  return { element: root, update(next = {}) { o = { ...o, ...next }; paint(); } };
}

export function escapeText(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
}

/** Writes a value into a page's own field the way typing would, so the page's listeners apply it. */
export function writeField(field, value, { commit = true } = {}) {
  if (!field || field.disabled || field.readOnly) return;
  if (field.type === 'checkbox') field.checked = Boolean(value); else field.value = String(value);
  field.dispatchEvent(new Event('input', { bubbles: true }));
  if (commit) field.dispatchEvent(new Event('change', { bubbles: true }));
}

/**
 * A small value with a caret that picks from one of the page's own <select>s: it copies that select's
 * options on every paint and writes the choice back into it.
 */
export function createPick(options) {
  let o = { ...options };
  const root = document.createElement('label');
  root.className = 'sd-pick';
  root.innerHTML = '<small class="sd-dial-label"></small><select></select>';
  const select = root.querySelector('select');
  select.addEventListener('change', () => o.onPick?.(select.value));
  function paint() {
    root.querySelector('small').textContent = o.label || '';
    const source = o.source?.();
    root.hidden = !source;
    if (!source) return;
    const key = [...source.options].map(option => option.value + '\u0001' + option.textContent).join('\u0002');
    if (select.dataset.key !== key) { select.dataset.key = key; select.innerHTML = [...source.options].map(option => `<option value="${escapeText(option.value)}">${escapeText(option.textContent)}</option>`).join(''); }
    select.value = source.value;
    select.disabled = source.disabled;
    select.title = source.value;
  }
  paint();
  return { element: root, update(next = {}) { o = { ...o, ...next }; paint(); } };
}

/**
 * Keeps a deck's band (after the drawer head) and foot line (at the end) inside a settings panel and
 * repaints them whenever the page changes its own fields — but never in reaction to the band itself.
 */
export function attachDeck(panel, { band, foot, paint, after = ':scope > .sf-drawer-head' }) {
  let frame = 0;
  const place = () => {
    const head = panel.querySelector(after);
    if (band && band.parentElement !== panel) (head ? head.after(band) : panel.prepend(band));
    if (foot && (foot.parentElement !== panel || panel.lastElementChild !== foot)) panel.append(foot);
  };
  const schedule = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; place(); paint(); }); };
  const own = node => band?.contains(node) || foot?.contains(node);
  const observer = new MutationObserver(records => { if (records.some(record => !own(record.target) && record.target !== panel)) schedule(); });
  observer.observe(panel, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-pressed', 'disabled', 'readonly', 'min', 'max', 'value', 'checked'] });
  const onField = event => { if (!own(event.target)) schedule(); };
  panel.addEventListener('input', onField);
  panel.addEventListener('change', onField);
  place(); paint();
  return {
    paint: schedule,
    unmount() { observer.disconnect(); panel.removeEventListener('input', onField); panel.removeEventListener('change', onField); cancelAnimationFrame(frame); band?.remove(); foot?.remove(); },
  };
}
