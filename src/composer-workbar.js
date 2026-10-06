import { t } from './i18n.js';
import './locales/composer-work.js';
import { iconPath, renderIcon } from './icons.js';
import { renderComposerIconButton } from './composer-controls.js';

export const workText = (key, values) => t('composerWork.' + key, values);
export const workEscape = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const action = (name, icon, label, attributes, disabled) => renderComposerIconButton({icon,label,disabled,className:'composer-control-bare',attributes:attributes || `data-work-action="${name}"`});

export function renderComposerWorkbar({kind='',tabs=[],activeId='',modesHtml='',toolsHtml='',newAttributes='',openAttributes='',tabAttributes,closeAttributes,disabled=false,titleLabel}={}) {
  return `<header class="composer-workbench-toolbar composer-workbar" data-composer-workbar="${workEscape(kind)}">
    <div class="composer-workbar-actions">${action('new','plus',workText('new'),newAttributes,disabled)}${action('open','action-open-library',workText('open'),openAttributes,disabled)}</div>
    <div class="composer-work-tabs" role="tablist" aria-label="${workEscape(titleLabel || workText('works'))}">${tabs.map(tab => {
      const selected=tab.id===activeId, title=tab.title || workText('untitled');
      return `<div class="composer-work-tab${selected?' is-active':''}" data-work-tab="${workEscape(tab.id)}"><button type="button" class="composer-work-tab-button" role="tab" aria-selected="${selected}" tabindex="${selected?0:-1}" title="${workEscape(title)}" ${tabAttributes?.(tab.id) || `data-work-action="activate" data-work-id="${workEscape(tab.id)}"`}${disabled?' disabled':''}>${workEscape(title)}</button>${tab.closable===false?'<span class="composer-work-tab-placeholder" aria-hidden="true"></span>':action('close','x',workText('close',{title}),closeAttributes?.(tab.id) || `data-work-action="close" data-work-id="${workEscape(tab.id)}"`,disabled)}</div>`;
    }).join('')}</div>
    ${modesHtml?`<nav class="composer-work-modes" aria-label="${workEscape(workText('mode'))}">${modesHtml}</nav>`:''}<div class="composer-workbar-tools">${toolsHtml}</div>
  </header>`;
}

export function renderWorkMode({id='',label='',iconName='image',active=false,attributes='',role='button'}={}) {
  const state=role==='tab'?`role="tab" aria-selected="${active}" tabindex="${active?0:-1}"`:`aria-pressed="${active}"`;
  return `<button type="button" class="composer-work-mode" data-work-mode="${workEscape(id)}" ${state} ${attributes} style="--composer-control-icon:url('${iconPath(iconName)}')"><span class="composer-work-mode-icon" aria-hidden="true">${renderIcon(iconName,{size:16})}</span><span>${workEscape(label)}</span></button>`;
}

export function renderWorkDialogs() {
  return `<dialog class="composer-work-dialog composer-saved-work-dialog" data-work-picker aria-label="${workEscape(workText('open'))}"><form method="dialog"><header><h2>${workEscape(workText('open'))}</h2>${action('dismiss','x',workText('cancel'))}</header><label class="composer-saved-work-search"><span class="sr-only">${workEscape(workText('search'))}</span>${renderIcon('search',{size:16})}<input type="search" data-work-query placeholder="${workEscape(workText('search'))}" aria-label="${workEscape(workText('search'))}"></label><div data-work-list-controls></div><div class="composer-work-dialog-list" data-work-list></div></form></dialog>
    <dialog class="composer-work-dialog" data-work-rename><form><header><h2>${workEscape(workText('rename'))}</h2></header><label class="field"><span>${workEscape(workText('name'))}</span><input data-work-name maxlength="160" required></label><footer><button type="button" class="button" data-work-action="dismiss">${workEscape(workText('cancel'))}</button><button class="button primary" type="submit">${workEscape(workText('confirm'))}</button></footer></form></dialog>`;
}

// Picker rows keep the open action separate from delete/restore controls.
export function renderSavedWorkRow({id='',title='',saveKind='auto',date='',deleted=false,openAttributes='',deleteAttributes='',restoreAttributes='',disabled=false,detail=''}={}) {
  const kind=saveKind==='manual'?'manual':'auto',label=title||workText('untitled');
  const metadata=`<span class="composer-saved-work-meta"><span class="composer-saved-work-badge" data-save-kind="${kind}">${workEscape(workText(kind==='manual'?'manualSaved':'autosaved'))}</span>${date?`<time>${workEscape(date)}</time>`:''}${detail?`<span>${workEscape(detail)}</span>`:''}</span>`;
  const contents=`<strong>${workEscape(label)}</strong>${metadata}`;
  const main=deleted?`<div class="composer-work-dialog-row composer-saved-work-copy">${contents}</div>`:`<button type="button" class="composer-work-dialog-row composer-saved-work-open" ${openAttributes}${disabled?' disabled':''}>${contents}</button>`;
  const control=deleted?restoreAttributes&&renderComposerIconButton({icon:'rotate-ccw',label:workText('restoreWork',{title:label}),disabled,attributes:restoreAttributes,className:'composer-control-bare composer-saved-work-restore'}):deleteAttributes&&renderComposerIconButton({icon:'trash-2',label:workText('deleteWork',{title:label}),disabled,attributes:deleteAttributes,className:'composer-control-bare composer-saved-work-delete'});
  return `<div class="composer-saved-work-row" data-saved-work="${workEscape(id)}"${deleted?' data-deleted="true"':''}>${main}<div class="composer-saved-work-actions">${control||''}</div></div>`;
}

export function renderSavedWorkControls({showDeleted=false,count=0,attributes='data-work-action="toggle-deleted"',disabled=false}={}) {
  return `<div class="composer-saved-work-controls"><p>${workEscape(workText(showDeleted?'deletedHelp':'savedListHelp'))}</p><button type="button" class="composer-saved-work-toggle" ${attributes} aria-pressed="${showDeleted}"${disabled?' disabled':''}>${workEscape(workText(showDeleted?'showSaved':'showDeleted',{count}))}</button></div>`;
}
