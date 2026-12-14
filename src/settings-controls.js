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

/** Shape tiles: each choice drawn as its own outline. options: label, choices [{value,label,w,h,title}], value, onChange. */
export function createShapeTiles(options) {
  let o = { ...options };
  const root = document.createElement('div');
  root.className = 'sd-shapes';
  root.setAttribute('role', 'radiogroup');
  root.addEventListener('click', event => {
    const tile = event.target.closest('[data-sd-shape]');
    if (!tile || tile.disabled || tile.getAttribute('aria-checked') === 'true') return;
    o.onChange?.(tile.dataset.sdShape, event);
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
  root.addEventListener('click', event => { if (!o.disabled) o.onChange?.(!o.on, event); });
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

// Keep the origin on the one event forwarded to the native control.
// Neither the DOM nor a later synthetic change carries this information.
const directSettings = new WeakSet();
export function takeSettingGesture(event) {
  return directSettings.delete(event);
}
function dispatchSetting(field, event, source) {
  if (source?.isTrusted && source.currentTarget && source instanceof field.ownerDocument.defaultView.Event) directSettings.add(event);
  try { field.dispatchEvent(event); } finally { directSettings.delete(event); }
}
export function clickSetting(button, source) {
  if (!button || button.matches(':disabled')) return;
  if (!source?.isTrusted) { button.click(); return; }
  const view = button.ownerDocument.defaultView;
  dispatchSetting(button, new view.MouseEvent('click', { bubbles: true, cancelable: true, composed: true, view }), source);
}
/** Writes a value into a page's own field the way typing would, so the page's listeners apply it. */
export function writeField(field, value, { commit = true, source } = {}) {
  if (!field || field.disabled || field.readOnly) return;
  if (field.type === 'checkbox') field.checked = Boolean(value); else field.value = String(value);
  dispatchSetting(field, new Event('input', { bubbles: true }), commit ? source : undefined);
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
  root.innerHTML = '<small class="sd-dial-label"></small><select data-choice-picker></select>';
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
  // The page's own window (not a global), so the deck also mounts where these are absent, as in tests.
  const view = panel.ownerDocument?.defaultView || globalThis;
  const nextFrame = view.requestAnimationFrame ? callback => view.requestAnimationFrame(callback) : callback => setTimeout(callback, 16);
  const dropFrame = view.cancelAnimationFrame ? id => view.cancelAnimationFrame(id) : id => clearTimeout(id);
  const place = () => {
    const head = panel.querySelector(after);
    if (band && band.parentElement !== panel) (head ? head.after(band) : panel.prepend(band));
    if (foot && (foot.parentElement !== panel || panel.lastElementChild !== foot)) panel.append(foot);
  };
  const schedule = () => { if (!frame) frame = nextFrame(() => { frame = 0; place(); paint(); }); };
  // The deck's own nodes, parts it adds inside the page ([data-sd-own]) and the app's dropdowns repaint
  // themselves; none of that is the page changing its fields.
  const own = node => { const element = node.nodeType === 1 ? node : node.parentElement; return Boolean(band?.contains(node) || foot?.contains(node) || element?.closest?.('[data-sd-own], .choice-picker')); };
  const observer = view.MutationObserver ? new view.MutationObserver(records => { if (records.some(record => !own(record.target) && record.target !== panel)) schedule(); }) : null;
  observer?.observe(panel, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-pressed', 'disabled', 'readonly', 'min', 'max', 'value', 'checked'] });
  const onField = event => { if (!own(event.target)) schedule(); };
  panel.addEventListener('input', onField);
  panel.addEventListener('change', onField);
  place(); paint();
  return {
    paint: schedule,
    unmount() { observer?.disconnect(); panel.removeEventListener('input', onField); panel.removeEventListener('change', onField); dropFrame(frame); band?.remove(); foot?.remove(); },
  };
}

/** A row of tiles for a short list of choices (file format, newline handling): one press, no dropdown. */
export function createSegment(options) {
  let o = { ...options };
  const root = document.createElement('div');
  root.className = 'sd-segment';
  root.innerHTML = '<small class="sd-dial-label"></small><div class="sd-segment-row" role="radiogroup"></div>';
  const row = root.querySelector('.sd-segment-row');
  row.addEventListener('click', event => {
    const tile = event.target.closest('button[data-value]');
    if (tile && !o.disabled && tile.dataset.value !== o.value) o.onChange?.(tile.dataset.value);
  });
  function paint() {
    root.querySelector('small').textContent = o.label || '';
    root.querySelector('small').hidden = !o.label;
    row.setAttribute('aria-label', o.label || '');
    const choices = o.choices || [];
    const key = choices.map(choice => choice.value + '\u0001' + choice.label).join('\u0002');
    if (row.dataset.key !== key) {
      row.dataset.key = key;
      row.innerHTML = choices.map(choice => `<button type="button" role="radio" data-value="${escapeText(choice.value)}">${escapeText(choice.label)}</button>`).join('');
    }
    for (const tile of row.children) {
      const on = tile.dataset.value === o.value;
      tile.classList.toggle('is-on', on);
      tile.setAttribute('aria-checked', String(on));
      tile.disabled = Boolean(o.disabled);
    }
  }
  paint();
  return { element: root, update(next = {}) { o = { ...o, ...next }; paint(); } };
}

/**
 * A quiet line at the bottom of a deck ("Save  PNG · auto folder  ›") that opens its own panel right
 * under it. open/onToggle let the page keep the state across its redraws.
 */
export function createFootLine({ label, isOpen, onToggle }) {
  const root = document.createElement('div');
  root.className = 'sd-foot-line';
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'sd-foot';
  const panel = document.createElement('div');
  panel.className = 'sd-foot-panel';
  root.append(button, panel);
  button.addEventListener('click', () => onToggle?.(!isOpen()));
  return {
    element: root,
    panel,
    paint(summary) {
      const open = Boolean(isOpen());
      button.innerHTML = `${escapeText(label)} <b>${escapeText(summary || '')}</b><span class="sd-foot-caret" aria-hidden="true"></span>`;
      button.setAttribute('aria-expanded', String(open));
      root.classList.toggle('is-open', open);
      panel.hidden = !open;
    },
  };
}

/**
 * The save panel every Create page shares: format tiles, the format's own number (compression or
 * quality) as a dial, the workflow switch, and the folder as one line with browse and reset. It reads
 * the page's own save section (renderComposerOutputSettings) and writes back into it.
 */
export function createSavePanel({ section, autoFolder = 'auto' }) {
  const root = document.createElement('div');
  root.className = 'sd-save';
  const top = document.createElement('div');
  top.className = 'sd-save-row';
  const format = createSegment({ onChange: value => writeField(parts().format, value) });
  const detail = createDial({ step: 1, pxPerStep: 10, format: value => String(value),
    onInput: value => writeField(parts().detail, value, { commit: false }),
    onCommit: value => writeField(parts().detail, value) });
  const embed = createSwitchDial({ onChange: on => writeField(parts().embed, on) });
  top.append(format.element, detail.element, embed.element);

  const folder = document.createElement('div');
  folder.className = 'sd-folder';
  folder.innerHTML = '<small class="sd-dial-label"></small><div class="sd-folder-row"><span class="sd-folder-icon" aria-hidden="true"></span><input type="text" spellcheck="false"><button type="button" class="sd-folder-browse"></button><button type="button" class="sd-folder-reset"></button></div><code class="sd-folder-path"></code>';
  const input = folder.querySelector('input'), browse = folder.querySelector('.sd-folder-browse'), reset = folder.querySelector('.sd-folder-reset');
  input.addEventListener('change', () => writeField(parts().folder, input.value.trim()));
  input.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); input.blur(); } });
  browse.addEventListener('click', () => parts().browse?.click());
  reset.addEventListener('click', () => parts().reset?.click());
  const notes = document.createElement('p');
  notes.className = 'sd-save-notes';
  root.append(top, folder, notes);

  const text = node => node?.textContent?.trim() || '';
  function parts() {
    const s = section();
    const formatBox = s?.querySelector('.composer-output-format');
    const row = s?.querySelector('.composer-output-folder-row');
    const buttons = row ? [...row.querySelectorAll('button')] : [];
    return {
      format: formatBox?.querySelector('select'),
      fixed: formatBox?.querySelector('output'),
      detail: formatBox?.querySelector('input[type=number]'),
      embed: s?.querySelector('.composer-output-extra input[type=checkbox]'),
      folder: row?.querySelector('input'),
      browse: buttons.find(button => /browse/.test(button.dataset.ciAction || button.dataset.cvAction || button.dataset.action || '')) || buttons[0],
      reset: buttons.find(button => /reset/.test(button.dataset.ciAction || button.dataset.cvAction || button.dataset.action || '')) || buttons[1],
      folderLabel: s?.querySelector('.composer-output-label label') || s?.querySelector('.composer-output-folder label'),
      path: s?.querySelector('.composer-output-folder code'),
      notes: s ? [...s.querySelectorAll('.composer-output-notes p:not([hidden])')] : [],
    };
  }
  function paint() {
    const p = parts();
    root.hidden = !section();
    if (!section()) return;
    const select = p.format;
    format.element.hidden = !select && !p.fixed;
    // A page with only one format shows it as a single lit tile.
    if (!select && p.fixed) format.update({ label: text(p.fixed.parentElement?.querySelector('span')), value: 'fixed', disabled: true, choices: [{ value: 'fixed', label: text(p.fixed) }] });
    if (select) format.update({ label: text(select.closest('label')?.querySelector('span')), value: select.value, disabled: select.disabled, choices: [...select.options].filter(option => !option.hidden).map(option => ({ value: option.value, label: option.textContent.trim() })) });
    detail.element.hidden = !p.detail;
    if (p.detail) {
      const field = p.detail;
      detail.update({ label: text(field.closest('label')?.querySelector('span')), value: field.valueAsNumber, min: Number(field.min || 0), max: Number(field.max || 100), step: Number(field.step) || 1, pxPerStep: Number(field.max || 100) - Number(field.min || 0) > 20 ? 4 : 10, readonly: field.disabled });
    }
    embed.element.hidden = !p.embed;
    if (p.embed) {
      const label = text(p.embed.closest('label'));
      embed.update({ label, on: p.embed.checked, disabled: p.embed.disabled, onText: '', offText: '' });
    }
    folder.hidden = !p.folder;
    if (p.folder) {
      folder.querySelector('small').textContent = text(p.folderLabel);
      if (document.activeElement !== input) input.value = p.folder.value;
      input.placeholder = p.folder.placeholder || autoFolder;
      input.maxLength = p.folder.maxLength > 0 ? p.folder.maxLength : 180;
      input.disabled = p.folder.disabled;
      for (const [mine, theirs] of [[browse, p.browse], [reset, p.reset]]) {
        mine.hidden = !theirs;
        if (!theirs) continue;
        mine.disabled = theirs.disabled;
        mine.title = theirs.title || theirs.getAttribute('aria-label') || '';
        mine.setAttribute('aria-label', mine.title);
      }
      const path = folder.querySelector('code');
      path.textContent = text(p.path);
      path.title = p.path?.title || path.textContent;
    }
    notes.textContent = p.notes.map(text).filter(Boolean).join(' ');
    notes.hidden = !notes.textContent;
  }
  return { element: root, paint, summary() { const p = parts(); return [p.format?.selectedOptions?.[0]?.textContent?.trim() || text(p.fixed), p.folder?.value?.trim() || autoFolder].filter(Boolean).join(' · '); } };
}
