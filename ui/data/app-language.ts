// The screen language, kept by the server so an AI can change it as well (MCP settings_language_update).
// Read when the app opens and again whenever the person comes back to the AWIW window or tab: an AI changes it while
// the person talks to the AI elsewhere, so coming back is the moment it can have changed. No timer polls it — a person
// looking at AWIW is not changing it through an AI at that moment.
// `locale: null` means it was never set; the shell then sends the language picked in this browser (shared/i18n.js keeps it
// in localStorage, so the first picture is drawn in the right language before the server answers).
import { appRequest } from '../../shared/app-request.js';
import { getLocale, hasChosenLocale, setLocale } from '../../shared/i18n.js';
import { createLive, readFrom, unread, type Reading } from './live.ts';
import type { Locale } from './settings-types.ts';

const appLanguage = createLive<Reading<{ locale: Locale | null }>>({
  initial: unread(), read: readFrom('/api/settings/language'), delay: () => null,
});
const comeBack = () => { if (!document.hidden) appLanguage.nudge(); };
globalThis.document?.addEventListener('visibilitychange', comeBack);
globalThis.window?.addEventListener('focus', comeBack);

async function saveLanguage(locale: Locale) {
  const data: { locale: Locale } = await appRequest('/api/settings/language', { body: { locale } });
  appLanguage.set({ data, error: null });
  return data;
}

/** The one way the language changes on this side: shown at once (this browser's copy) and kept by the server. A read
 *  already on its way is dropped, so an older answer cannot turn the screen back. Rejects when the server did not keep it. */
export function chooseLanguage(locale: Locale) {
  setLocale(locale);
  appLanguage.set({ data: { locale }, error: null });
  return saveLanguage(locale);
}

/** A first start where nobody chose a language yet: on a Korean PC it is Korean. */
export async function startInPcLanguage() {
  const { data } = await appLanguage.fresh();
  if (data?.locale === null && !hasChosenLocale() && navigator.language.startsWith('ko')) await chooseLanguage('ko').catch(() => { /* this browser keeps it */ });
}

/** The shell follows the server's language whenever it is read (opening, coming back to the window). When the server
 *  never had one, the language picked in this browser is sent once; a browser where nobody picked one sends nothing. Returns the stop. */
export function followServerLanguage() {
  return appLanguage.subscribe(({ data }) => {
    if (!data) return;
    if (data.locale === null) { if (hasChosenLocale()) void saveLanguage(getLocale() === 'ko' ? 'ko' : 'en').catch(() => { /* asked again next time the window is opened */ }); }
    else if (data.locale !== getLocale()) setLocale(data.locale);
  });
}
