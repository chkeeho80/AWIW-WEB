const STORAGE_KEY = 'awiw.language';
const messages = { en: Object.create(null), ko: Object.create(null) };
let locale = 'en';
let chosen = false;
try {
  // Only a page remembers the language; a server that reads this file has no storage of its own.
  const saved = globalThis.document && globalThis.localStorage?.getItem(STORAGE_KEY);
  if (saved === 'en' || saved === 'ko') { locale = saved; chosen = true; }
} catch { /* Storage may be unavailable; English remains the default. */ }

export const getLocale = () => locale;
// False while this browser only shows the default: nobody picked a language here, so it must not decide for the app.
export const hasChosenLocale = () => chosen;

// Pick the line for the current language from two written in place. Two argument orders grew up in the screens, so
// both are kept here, once each, instead of a copy in every file: koEn(korean, english) and enKo(english, korean).
export const koEn = (ko, en) => locale === 'ko' ? ko : en;
export const enKo = (en, ko) => locale === 'ko' ? ko : en;

export function registerMessages(namespace, translations) {
  for (const language of ['en', 'ko']) {
    for (const [key, value] of Object.entries(translations[language] || {})) {
      if (typeof value === 'string') messages[language][`${namespace}.${key}`] = value;
    }
  }
}

// Values are plain text. Renderers escape the result when inserting HTML.
export function t(key, values = {}) {
  const text = messages[locale][key] ?? messages.en[key] ?? key;
  return text.replace(/\{(\w+)\}/g, (match, name) => Object.hasOwn(values, name) ? String(values[name]) : match);
}

export function setLocale(next) {
  if (!['en', 'ko'].includes(next)) return false;
  locale = next;
  chosen = true;
  let saved = true;
  try { globalThis.localStorage?.setItem(STORAGE_KEY, next); } catch { saved = false; }
  if (typeof document !== 'undefined') document.documentElement.lang = locale;
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('awiw:languagechange', { detail: { locale } }));
  return saved;
}

export function translateDocument(root = document) {
  document.documentElement.lang = locale;
  root.querySelectorAll('[data-i18n]').forEach(node => { node.textContent = t(node.dataset.i18n); });
  for (const attribute of ['aria-label', 'title', 'placeholder']) {
    root.querySelectorAll(`[data-i18n-${attribute}]`).forEach(node => {
      node.setAttribute(attribute, t(node.getAttribute(`data-i18n-${attribute}`)));
    });
  }
}
