import { t } from '../shared/i18n.js';
import './locales/composer-start.js';
import { workEscape, workText } from './composer-workbar.js';
import { renderIcon } from './icons.js';

export const composerStartText = (key,values) => t('composerStart.' + key,values);

// Each composer supplies its real entry actions; the empty workspace uses one layout.
export function renderComposerStart({kind,title,description,choices=[],openAttributes='data-work-action="open"',openDisabled=false,toolsHtml='',statusHtml='',contentHtml=''}={}) {
  const esc=workEscape;
  return `<section class="composer-start" data-composer-start="${esc(kind)}"><div class="composer-start-copy"><h2>${esc(title||composerStartText(kind+'Title'))}</h2><p class="composer-start-description">${esc(description||composerStartText('description'))}</p><div class="composer-start-choices">${choices.map(choice=>`<button type="button" class="composer-start-choice" ${choice.attributes||''}${choice.disabled?' disabled':''}>${choice.icon?`<span class="composer-start-choice-icon" aria-hidden="true">${renderIcon(choice.icon,{size:20})}</span>`:''}<strong>${esc(choice.label)}</strong>${choice.description?`<small>${esc(choice.description)}</small>`:''}${choice.status?`<span class="composer-start-choice-status">${esc(choice.status)}</span>`:''}</button>`).join('')}</div>${statusHtml?`<div class="composer-start-status" role="status">${statusHtml}</div>`:''}<div class="composer-start-actions"><button type="button" class="button composer-start-open" ${openAttributes}${openDisabled?' disabled':''}>${renderIcon('action-open-library',{size:16})}<span>${esc(workText('open'))}</span></button>${toolsHtml}</div>${contentHtml?`<div class="composer-start-content">${contentHtml}</div>`:''}</div></section>`;
}
