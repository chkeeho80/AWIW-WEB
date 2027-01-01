// Load before stylesheets. UI size is a browser preference, independent of
// creative output dimensions, work settings and the operating-system scale.
(() => {
  const win = window, root = win.document.documentElement, key = 'awiw.ui-scale';
  const choices = new Set(['auto', '100', '125', '150']);
  let preference = 'auto', persisted = true;
  try {
    const saved = win.localStorage.getItem(key);
    if (choices.has(saved)) preference = saved;
  } catch { persisted = false; }
  let current;
  const subscribers = new Set();
  function snapshot() {
    return { ...current };
  }
  function apply() {
    const width = Math.max(1, Number(win.innerWidth) || 1920);
    const height = Math.max(1, Number(win.innerHeight) || 1080);
    const recommended = width >= 3200 ? 1.5 : width >= 2400 ? 1.25 : 1;
    // CSS viewport space already reflects display/browser enlargement. Do not
    // infer a physical monitor size or zoom setting from devicePixelRatio.
    const autoScale = recommended;
    const scale = preference === 'auto' ? autoScale : Number(preference) / 100;
    const logicalWidth = width / scale, logicalHeight = height / scale;
    current = { preference, scale, autoScale, width, height, logicalWidth, logicalHeight, persisted };
    root.dataset.uiScale = preference;
    root.dataset.uiViewport = logicalWidth <= 720 ? 'mobile' : logicalWidth < 1200 ? 'compact' : 'wide';
    root.style.setProperty('--awiw-ui-scale', String(scale));
    root.style.setProperty('--awiw-viewport-width', `${logicalWidth}px`);
    root.style.setProperty('--awiw-viewport-height', `${logicalHeight}px`);
    for (const subscriber of subscribers) subscriber(snapshot());
    win.dispatchEvent(new win.CustomEvent('awiw:uiscalechange', { detail: snapshot() }));
    return snapshot();
  }
  function set(value) {
    value = String(value);
    if (!choices.has(value)) return false;
    preference = value;
    try { win.localStorage.setItem(key, value); persisted = true; } catch { persisted = false; }
    apply();
    return true;
  }
  win.awiwUiScale = Object.freeze({
    get: () => preference, set, snapshot, refresh: apply,
    subscribe(callback) {
      if (typeof callback !== 'function') return () => {};
      subscribers.add(callback);
      callback(snapshot());
      return () => subscribers.delete(callback);
    },
  });
  win.addEventListener('resize', apply, { passive: true });
  win.addEventListener('storage', event => {
    if (event.key !== key && event.key !== null) return;
    preference = choices.has(event.newValue) ? event.newValue : 'auto';
    persisted = true;
    apply();
  });
  apply();
})();
