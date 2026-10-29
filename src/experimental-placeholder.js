import { t } from './i18n.js';
import './locales/shell.js';

// Paused routes render locally: no owner preparation, saved-work loading or writes.
export function renderExperimentalPlaceholder({kind,icon=()=>'',escapeHtml=value=>String(value).replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]))}={}) {
  if (!['music-video','radio'].includes(kind)) return '';
  return `<section class="experimental-placeholder" data-experimental-paused="${kind}">${icon(kind==='radio'?'radio':'director-board')}<h2>${escapeHtml(t('shell.experimentalPausedTitle'))}</h2><p>${escapeHtml(t('shell.'+(kind==='radio'?'radioComposer':'musicVideoComposer')))}</p><p class="experimental-placeholder-preserved">${escapeHtml(t('shell.experimentalPausedPreserved'))}</p></section>`;
}
