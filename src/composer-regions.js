import { subscribePanelSizeReset, panelSizePreferenceKey, readPanelSizePreference, clearPanelSizePreference } from './panel-size-preferences.js';
import { readUiScale } from './ui-geometry.js';

/** Keep width calculations aligned with the shared CSS panel tracks. */
export function readPanelGeometry(host) {
  const view = host?.ownerDocument?.defaultView;
  const root = host?.ownerDocument?.documentElement;
  const styles = host && view?.getComputedStyle ? [view.getComputedStyle(host), ...(root && root !== host ? [view.getComputedStyle(root)] : [])] : [];
  const size = (names, fallback) => {
    for (const style of styles) for (const name of names) {
      const value = parseFloat(style.getPropertyValue(name));
      if (Number.isFinite(value) && value > 0) return value;
    }
    return fallback;
  };
  return {
    dividerWidth: size(['--composer-divider-width', '--panel-divider-width'], 12),
    collapsedWidth: size(['--composer-collapsed-width', '--panel-collapsed-width'], 20),
  };
}

/** Resize existing work regions without replacing their inputs or media. */
export function bindComposerSplitters(host, {key = '', splitters = [], onResize, breakpoint = 1000, storage} = {}) {
  if (!host?.querySelector || !host.style) return {dispose() {}, refresh() {}, reset() {}};
  const view = host.ownerDocument?.defaultView;
  if (storage === undefined) try { storage = view?.localStorage; } catch {}
  const records = [], removeListeners = [], widths = new Map();
  let dragging = null, disposed = false, refreshing = false;
  const find = value => typeof value === 'string' ? host.querySelector(value) : value;
  const listen = (element, type, handler) => {
    element?.addEventListener(type, handler);
    removeListeners.push(() => element?.removeEventListener(type, handler));
  };
  const uiScale = () => readUiScale(view);
  const desktop = () => !view || view.innerWidth / uiScale() >= breakpoint;
  const collapsed = record => record.options.isCollapsed?.() === true || Boolean(record.handle.closest?.('[hidden]') || record.panel.closest?.('[hidden]'));
  const limits = record => {
    const width = host.getBoundingClientRect().width / uiScale();
    const configuredMin = typeof record.options.min === 'function' ? record.options.min() : record.options.min;
    const requestedMin = Number(configuredMin) || 240;
    const configuredMax = typeof record.options.max === 'function' ? record.options.max() : record.options.max;
    const numericMax = Number(configuredMax);
    const upperLimit = configuredMax != null && Number.isFinite(numericMax) ? numericMax : Infinity;
    const max = Math.max(0, Math.floor(Math.min(upperLimit, width * (record.options.maxRatio || .7))));
    return {min: Math.min(Math.ceil(requestedMin), max), max};
  };
  const measured = record => {
    const width = record.panel.getBoundingClientRect().width / uiScale();
    // An opt-in scrollbar extends into the existing gap, outside the saved panel track.
    const outset = record.panel.classList?.contains('shell-balanced-scroll') ? parseFloat(record.panel.style.getPropertyValue('--shell-scroll-outset')) || 0 : 0;
    return Math.max(0, width - outset);
  };
  const save = record => {
    if (!record.storageKey) return;
    const value = record.options.preservePreferredWidth && record.preferred != null ? record.preferred : record.value;
    try { storage?.setItem(record.storageKey, String(value)); } catch {}
  };
  const setWidth = (record, value, persist = false, userResize = false) => {
    const {min, max} = limits(record);
    if (!max || !Number.isFinite(value)) return;
    record.value = Math.round(Math.max(min, Math.min(max, value)));
    if (record.options.preservePreferredWidth && (persist || userResize)) record.preferred = record.value;
    record.pending = false;
    host.style.setProperty(record.options.variable, `${record.value}px`);
    onResize?.(record.options, record.value);
    const applied = parseFloat(host.style.getPropertyValue(record.options.variable));
    if (Number.isFinite(applied) && applied > 0) record.value = applied;
    if (record.options.preservePreferredWidth && (persist || userResize)) record.preferred = record.value;
    if (persist) save(record);
  };
  const refresh = () => {
    if (disposed || refreshing) return;
    refreshing = true;
    try {
      for (const record of records) {
        const {min, max} = limits(record);
        const disabled = !desktop() || collapsed(record) || !max;
        if (!disabled) {
          const current = measured(record);
          // Responsive bounds change the applied width without replacing the user's chosen width.
          if (record.options.preservePreferredWidth && record.preferred != null) {
            const target = Math.round(Math.max(min, Math.min(max, record.preferred)));
            if (record.pending || Math.round(current) !== target || record.value !== target) setWidth(record, record.preferred);
          } else if (record.value != null) {
            const applied = parseFloat(host.style.getPropertyValue(record.options.variable));
            if (!record.pending && Number.isFinite(applied) && applied > 0) record.value = applied;
            if (record.pending || record.value < min || record.value > max) setWidth(record, record.value);
          } else if (current < min || current > max) {
            if (record.options.preservePreferredWidth) record.preferred = current;
            setWidth(record, current);
          }
        }
        const current = Math.round(measured(record));
        record.handle.setAttribute('aria-disabled', String(disabled));
        record.handle.setAttribute('aria-valuemin', String(disabled ? 0 : min));
        record.handle.setAttribute('aria-valuemax', String(disabled ? Math.max(current, max) : max));
        record.handle.setAttribute('aria-valuenow', String(current));
        record.handle.tabIndex = disabled ? -1 : 0;
      }
    } finally { refreshing = false; }
  };
  const resetRecord = record => {
    record.value = null;
    record.preferred = null;
    record.pending = false;
    host.style.removeProperty(record.options.variable);
    if (record.storageKey) clearPanelSizePreference(storage, key, record.options.variable);
    onResize?.(record.options, null);
    refresh();
  };
  const finishDrag = (event, persist = true) => {
    if (!dragging || (event?.pointerId != null && event.pointerId !== dragging.pointerId)) return;
    const {record, pointerId} = dragging;
    dragging = null;
    if (persist && record.value != null) save(record);
    try { record.handle.releasePointerCapture?.(pointerId); } catch {}
    host.classList.remove('composer-regions-resizing');
    host.ownerDocument?.body?.classList.remove('composer-is-resizing');
    refresh();
  };
  for (const options of splitters) {
    const handle = find(options.selector), panel = find(options.panel);
    if (!handle?.addEventListener || !panel?.getBoundingClientRect || !/^--[\w-]+$/.test(options.variable || '')) continue;
    let widthState = widths.get(options.variable);
    if (!widthState) { widthState = {value:null,preferred:null,pending:false}; widths.set(options.variable, widthState); }
    const record = {
      handle, panel, options, storageKey:panelSizePreferenceKey(key, options.variable),
      get value() { return widthState.value; }, set value(value) { widthState.value = value; },
      get preferred() { return widthState.preferred; }, set preferred(value) { widthState.preferred = value; },
      get pending() { return widthState.pending; }, set pending(value) { widthState.pending = value; },
    };
    records.push(record);
    handle.setAttribute('role', 'separator');
    handle.setAttribute('aria-orientation', 'vertical');
    let saved;
    saved = Number(readPanelSizePreference(storage, key, options.variable));
    if (saved > 0 && record.value == null) { record.value = saved; record.preferred = saved; record.pending = true; }
    listen(handle, 'pointerdown', event => {
      if (event.button !== 0 || !desktop() || collapsed(record) || !limits(record).max) return;
      event.preventDefault();
      handle.focus();
      dragging = {record, pointerId:event.pointerId, x:event.clientX, width:measured(record)};
      host.classList.add('composer-regions-resizing');
      host.ownerDocument?.body?.classList.add('composer-is-resizing');
      try { handle.setPointerCapture?.(event.pointerId); } catch {}
    });
    listen(handle, 'pointermove', event => {
      if (dragging?.record !== record || event.pointerId !== dragging.pointerId) return;
      if (!desktop() || collapsed(record)) { finishDrag(event); return; }
      setWidth(record, dragging.width + (event.clientX - dragging.x) / uiScale() * (options.direction || 1), false, true);
      refresh();
    });
    listen(handle, 'pointerup', finishDrag);
    listen(handle, 'pointercancel', finishDrag);
    listen(handle, 'lostpointercapture', finishDrag);
    listen(handle, 'dblclick', () => { if (desktop() && !collapsed(record)) resetRecord(record); });
    listen(handle, 'keydown', event => {
      if (!desktop() || collapsed(record)) return;
      if (event.key === 'Escape') { finishDrag(); return; }
      const {min, max} = limits(record);
      let next;
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') next = measured(record) + (event.key === 'ArrowRight' ? 1 : -1) * (options.direction || 1) * (event.shiftKey ? 48 : 16);
      else if (event.key === 'Home') next = min;
      else if (event.key === 'End') next = max;
      else return;
      event.preventDefault();
      setWidth(record, next, true);
      refresh();
    });
  }
  listen(view, 'resize', () => { if (!desktop()) finishDrag(); refresh(); });
  listen(view, 'awiw:uiscalechange', () => { finishDrag(); refresh(); });
  listen(view, 'blur', () => finishDrag());
  const observer = view?.ResizeObserver ? new view.ResizeObserver(refresh) : null;
  observer?.observe(host);
  const reset = () => {
    if (disposed) return;
    finishDrag(undefined, false);
    // Clear every track before layout callbacks inspect the peer widths.
    for (const record of records) {
      record.value = null; record.preferred = null; record.pending = false;
      host.style.removeProperty(record.options.variable);
      if (record.storageKey) clearPanelSizePreference(storage, key, record.options.variable);
    }
    for (const record of records) onResize?.(record.options, null);
    refresh();
  };
  removeListeners.push(subscribePanelSizeReset(view, reset));
  refresh();
  return {
    refresh,
    reset,
    dispose() {
      finishDrag();
      disposed = true;
      observer?.disconnect();
      removeListeners.forEach(remove => remove());
    },
  };
}
