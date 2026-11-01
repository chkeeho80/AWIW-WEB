export const PANEL_SIZE_RESET_EVENT = 'awiw:panel-sizes-reset';
export const PANEL_SIZE_RESET_KEY = 'awiw.panel-sizes.reset';
const PANEL_SIZE_PREFIX = 'awiw.panel-size.v1.';

/** Every shared splitter owns a width in this namespace, including future panels. */
export function panelSizePreferenceKey(owner, variable) {
  if (typeof owner !== 'string' || !owner || owner.length > 300 || /[\u0000-\u001f\u007f]/.test(owner) || typeof variable !== 'string' || !/^--[\w-]+$/.test(variable)) return '';
  try { return `${PANEL_SIZE_PREFIX}${encodeURIComponent(owner)}.${encodeURIComponent(variable)}`; } catch { return ''; }
}

function panelSizeOwner(key) {
  if (typeof key !== 'string' || !key.startsWith(PANEL_SIZE_PREFIX)) return null;
  const value = key.slice(PANEL_SIZE_PREFIX.length), split = value.lastIndexOf('.');
  try {
    const owner = decodeURIComponent(value.slice(0, split)), variable = decodeURIComponent(value.slice(split + 1));
    return panelSizePreferenceKey(owner, variable) === key ? {owner, variable} : null;
  } catch { return null; }
}

// Migrate only this exact splitter's old value, and only remove it after the new
// copy is confirmed. A blocked write must not discard a usable saved width.
export function readPanelSizePreference(storage, owner, variable) {
  const key = panelSizePreferenceKey(owner, variable); if (!key || !storage) return null;
  let legacy;
  try {
    const saved = storage.getItem(key); if (saved != null) return saved;
    legacy = storage.getItem(`${owner}.${variable}`);
  } catch { return null; }
  if (legacy != null) try {
    storage.setItem(key, legacy);
    if (storage.getItem(key) === legacy) storage.removeItem(`${owner}.${variable}`);
  } catch { /* retain the old value if copying or removal is unavailable */ }
  return legacy ?? null;
}

export function clearPanelSizePreference(storage, owner, variable) {
  const key = panelSizePreferenceKey(owner, variable); if (!key || !storage) return false;
  let cleared = true;
  for (const name of [key, `${owner}.${variable}`]) try {
    storage.removeItem(name); if (storage.getItem(name) !== null) cleared = false;
  } catch { cleared = false; }
  return cleared;
}

// Widths are separate from collapse preferences, drafts and generation dimensions.
// Compatibility cleanup for widths saved before the shared namespace existed.
// New panels use panelSizePreferenceKey automatically; do not add them here.
const legacySizeKeys = [
  /^awiw\.asset-navigation\.[\w-]+\.width\.--asset-navigation-size$/,
  /^awiw\.assets\.detail\.[\w-]+\.--asset-detail-(?:visual|related)-width$/,
  /^awiw\.asset-regions\.components\.--components-inspector-size$/,
  /^prompt\.--p-materials-width$/,
  /^awiw\.composer\.image\.regions\.v1\.--ci-result-width$/,
  /^awiw\.composer\.image\.edit\.regions\.v1\.--ie-settings-width$/,
  /^awiw\.composer\.video\.studio\.regions\.v1\.--cv-input-width$/,
  /^awiw\.composer\.music\.regions\.--cm-(?:idea|listen)-width$/,
  /^awiw\.composer\.radio\.regions\.--cr-(?:idea|listen)-width$/,
  /^awiw\.composer\.voice\.regions\.--cvoice-(?:setup|result)-width$/,
  /^awiw\.director\.chat-panel\.--ff-chat-size$/,
  /^awiw\.workbench-region\.production-materials\.--pa-inspector-region-size$/,
  /^awiw\.comfy-region\.[\w-]+\.--comfy-region-size$/,
  /^awiw\.civitai-region\.[\w-]+\.--civitai-region-size$/,
];

export const isPanelSizePreferenceKey = key => Boolean(panelSizeOwner(key)) || typeof key === 'string' && legacySizeKeys.some(pattern => pattern.test(key));

/** Reset saved widths and notify live controllers without rebuilding their DOM. */
export function resetPanelSizes({view = globalThis.window, storage} = {}) {
  let persisted = true, removed = 0;
  if (storage === undefined) try { storage = view?.localStorage; } catch { persisted = false; }
  try {
    if (!storage || !Number.isInteger(storage.length) || typeof storage.key !== 'function') throw new Error('Browser storage is unavailable.');
    const savedKeys = Array.from({length:storage.length}, (_, index) => storage.key(index));
    const keys = new Set(savedKeys.filter(isPanelSizePreferenceKey));
    // If an earlier migration could not remove its old copy, reset that exact
    // counterpart too, so it cannot reappear on the next mount.
    for (const key of keys) {
      const owner = panelSizeOwner(key), legacy = owner && `${owner.owner}.${owner.variable}`;
      if (legacy && savedKeys.includes(legacy)) keys.add(legacy);
    }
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
