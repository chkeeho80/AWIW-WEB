// The language AWIW's screens are shown in. The server keeps it so an AI can read and change it as a person can
// (MCP settings_language_read / settings_language_update). Screen size, reduced motion and panel widths differ from
// device to device and stay in each browser (ui/screens/settings/SCREEN.md).
import { readFileSync } from 'node:fs';
import { fail } from './app-error.mjs';
import { createAtomicStateStore } from './atomic-state-store.mjs';

export const APP_LOCALES = Object.freeze(['en', 'ko']);

/** `locale` is null until a screen or an AI sets it once; the screen then hands over the language its browser had. */
export function createAppLanguage({ file }) {
  let locale = null;
  try { const saved = JSON.parse(readFileSync(file, 'utf8')); if (APP_LOCALES.includes(saved?.locale)) locale = saved.locale; }
  catch { /* not set yet */ }
  const store = createAtomicStateStore({ path: file, initialState: { locale } });
  return {
    read: () => ({ locale }),
    async save({ locale: next }) {
      if (!APP_LOCALES.includes(next)) throw fail(400, 'Choose the language en (English) or ko (Korean).');
      await store.save({ locale: next });
      locale = next;
      return { locale };
    },
    close: () => store.flush().catch(() => {}),
  };
}
