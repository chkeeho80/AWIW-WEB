import '../../../shared/locales/director-canvas.js';
import { getLocale, t } from '../../../shared/i18n.js';

/** This screen's words in the person's language. */
export const tr = (key: string, values?: Record<string, unknown>): string => t('directorCanvas.' + key, values);
/** Words that come with a recipe, in both languages. */
export const said = (words: { en: string; ko: string }) => getLocale() === 'ko' ? words.ko : words.en;
