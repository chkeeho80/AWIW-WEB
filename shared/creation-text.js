import {t} from './i18n.js';
import './locales/composer-work.js';
export const workText = (key, values) => t('composerWork.' + key, values);
// Works saved under another language keep that language's default name; show
// the default in the current language so the open works read as one list.
const DEFAULT_TITLES=new Set(['Untitled work','이름 없는 작업']);
export const isDefaultWorkTitle=title=>!title||DEFAULT_TITLES.has(String(title).trim());
export const tabTitle=title=>isDefaultWorkTitle(title)?workText('untitled'):title;
