const failure = message => Object.assign(new Error(message), { statusCode: 400 });

// These settings belong to this browser. Reuse the existing early theme, locale
// and motion stores so UI controls and a future browser adapter share behavior.
export function createBrowserPreferences({ readTheme, saveTheme, readLocale, saveLocale, readMotion, saveMotion, readUiScale, saveUiScale }) {
  const scaleAvailable = typeof readUiScale === 'function' && typeof saveUiScale === 'function';
  const snapshot = () => ({ scope: 'browser', theme: readTheme(), locale: readLocale(), reducedMotion: readMotion(),
    ...(scaleAvailable ? { uiScale: readUiScale() } : {}) });
  const validate = (value, options, fields) => {
    if (!value || typeof value !== 'object' || Array.isArray(value) || Object.getPrototypeOf(value) !== Object.prototype
      || Object.keys(value).some(key => !fields.includes(key))) throw failure('Use supported browser preference fields.');
    if (!options || typeof options !== 'object' || Array.isArray(options) || Object.getPrototypeOf(options) !== Object.prototype
      || Object.keys(options).some(key => key !== 'signal') || options.signal !== undefined && !(options.signal instanceof AbortSignal)) throw failure('Use valid browser preference options.');
    if (options.signal?.aborted) throw Object.assign(new Error('Browser preference action was cancelled.'), { statusCode: 499 });
    return { ...value };
  };
  return Object.freeze({
    async readBrowserSettings(value = {}, options = {}) { validate(value, options, []); return structuredClone(snapshot()); },
    async saveBrowserSettings(value = {}, options = {}) {
      const data = validate(value, options, ['theme', 'locale', 'reducedMotion', ...(scaleAvailable ? ['uiScale'] : [])]);
      if (data.theme !== undefined && !['light', 'dark', 'system'].includes(data.theme)) throw failure('Choose a supported theme.');
      if (data.locale !== undefined && !['en', 'ko'].includes(data.locale)) throw failure('Choose a supported language.');
      if (data.reducedMotion !== undefined && typeof data.reducedMotion !== 'boolean') throw failure('Reduced motion must be enabled or disabled.');
      if (Object.hasOwn(data,'uiScale') && !['auto', '100', '125', '150'].includes(data.uiScale)) throw failure('Choose a supported UI size.');
      const persistence = {};
      // Each owner applies the preference even if storage is unavailable. Report
      // that honestly; do not claim the preference will survive a new browser.
      if (Object.hasOwn(data, 'theme')) persistence.theme = saveTheme(data.theme) === true;
      if (Object.hasOwn(data, 'locale')) persistence.locale = saveLocale(data.locale) === true;
      if (Object.hasOwn(data, 'reducedMotion')) persistence.reducedMotion = saveMotion(data.reducedMotion) === true;
      if (Object.hasOwn(data, 'uiScale')) persistence.uiScale = saveUiScale(data.uiScale) === true;
      return structuredClone({ ...snapshot(), persisted: Object.values(persistence).every(Boolean), persistence });
    },
  });
}
