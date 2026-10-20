export const PANEL_SIZE_RESET_EVENT = 'awiw:panel-sizes-reset';
export const PANEL_SIZE_RESET_KEY = 'awiw.panel-sizes.reset';

// Widths are separate from collapse preferences, drafts and generation dimensions.
// Match only splitter-owned preferences, never clear the browser's other settings.
const sizeKeys = [
  /^awiw\.asset-navigation\.[\w-]+\.width\.--asset-navigation-size$/,
  /^awiw\.assets\.detail\.[\w-]+\.--asset-detail-(?:visual|related)-width$/,
  /^awiw\.asset-regions\.components\.--components-inspector-size$/,
  /^prompt\.--p-materials-width$/,
  /^awiw\.composer\.image\.regions\.v1\.--ci-result-width$/,
  /^awiw\.composer\.image\.edit\.regions\.v1\.--ie-settings-width$/,
  /^awiw\.composer\.video\.studio\.regions\.v1\.--cv-input-width$/,
  /^awiw\.composer\.music\.regions\.--cm-(?:idea|listen)-width$/,
  /^awiw\.composer\.radio\.regions\.--cr-(?:idea|listen)-width$/,
  /^awiw\.comfy-region\.[\w-]+\.--comfy-region-size$/,
  /^awiw\.civitai-region\.[\w-]+\.--civitai-region-size$/,
];

export const isPanelSizePreferenceKey = key => typeof key === 'string' && sizeKeys.some(pattern => pattern.test(key));

/** Reset saved widths and notify live controllers without rebuilding their DOM. */
export function resetPanelSizes({view = globalThis.window, storage} = {}) {
  let persisted = true, removed = 0;
  if (storage === undefined) try { storage = view?.localStorage; } catch { persisted = false; }
  try {
    if (!storage || !Number.isInteger(storage.length) || typeof storage.key !== 'function') throw new Error('Browser storage is unavailable.');
    const keys = Array.from({length:storage.length}, (_, index) => storage.key(index)).filter(isPanelSizePreferenceKey);
    for (const key of keys) {
      try { storage.removeItem(key); if (storage.getItem(key) !== null) throw new Error('Size was not removed.'); removed++; }
      catch { persisted = false; }
    }
    // A separate signal reaches other open tabs after the width removals finish.
    try { storage.setItem(PANEL_SIZE_RESET_KEY, `${Date.now()}.${Math.random()}`); }
    catch { persisted = false; }
  } catch { persisted = false; }
  if (view?.dispatchEvent && view.CustomEvent) view.dispatchEvent(new view.CustomEvent(PANEL_SIZE_RESET_EVENT));
  return {persisted, removed};
}

export function subscribePanelSizeReset(view, reset) {
  if (!view?.addEventListener) return () => {};
  const onStorage = event => {
    if (event.key !== PANEL_SIZE_RESET_KEY || event.newValue === null || event.newValue === event.oldValue) return;
    try { if (event.storageArea && event.storageArea !== view.localStorage) return; } catch { return; }
    reset();
  };
  view.addEventListener(PANEL_SIZE_RESET_EVENT, reset);
  view.addEventListener('storage', onStorage);
  return () => {
    view.removeEventListener(PANEL_SIZE_RESET_EVENT, reset);
    view.removeEventListener('storage', onStorage);
  };
}
