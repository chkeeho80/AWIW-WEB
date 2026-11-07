import { t } from './i18n.js';
import './locales/composer-work.js';
import { iconPath, renderIcon } from './icons.js';
import { renderComposerIconButton } from './composer-controls.js';

export const workText = (key, values) => t('composerWork.' + key, values);
export const workEscape = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const action = (name, icon, label, attributes, disabled) => renderComposerIconButton({icon,label,disabled,className:'composer-control-bare',attributes:attributes || `data-work-action="${name}"`});

export function renderComposerWorkbar({kind='',tabs=[],activeId='',modesHtml='',toolsHtml='',newAttributes='',openAttributes='',tabAttributes,closeAttributes,disabled=false,titleLabel,showNew=true,modesLeading=kind==='voice'}={}) {
  const modes=modesHtml?`<nav class="composer-work-modes" aria-label="${workEscape(workText('mode'))}">${modesHtml}</nav>`:'';
  return `<header class="composer-workbench-toolbar composer-workbar" data-composer-workbar="${workEscape(kind)}">
    ${modesLeading?modes:''}
    <div class="composer-workbar-actions">${showNew?action('new','plus',workText('new'),newAttributes,disabled):''}${action('open','action-open-library',workText('open'),openAttributes,disabled)}</div>
    <div class="composer-work-tabs" role="tablist" aria-label="${workEscape(titleLabel || workText('works'))}">${tabs.map(tab => {
      const selected=tab.id===activeId, title=tab.title || workText('untitled');
      return `<div class="composer-work-tab${selected?' is-active':''}" data-work-tab="${workEscape(tab.id)}"><button type="button" class="composer-work-tab-button" role="tab" aria-selected="${selected}" tabindex="${selected?0:-1}" title="${workEscape(title)}" ${tabAttributes?.(tab.id) || `data-work-action="activate" data-work-id="${workEscape(tab.id)}"`}${disabled?' disabled':''}>${workEscape(title)}</button>${tab.closable===false?'<span class="composer-work-tab-placeholder" aria-hidden="true"></span>':action('close','x',workText('close',{title}),closeAttributes?.(tab.id) || `data-work-action="close" data-work-id="${workEscape(tab.id)}"`,disabled)}</div>`;
    }).join('')}</div>
    ${modesLeading?'':modes}<div class="composer-workbar-tools">${toolsHtml}</div>
  </header>`;
}

// Readiness and save-state paints update the existing controls. Recreating even
// identical tabs interrupts focus, pointer clicks and decoded icon images.
function patchWorkbarNode(current,next) {
  if(current.nodeType===3){if(current.nodeValue!==next.nodeValue)current.nodeValue=next.nodeValue;return;}
  for(const attribute of [...current.attributes])if(!next.hasAttribute(attribute.name))current.removeAttribute(attribute.name);
  for(const attribute of [...next.attributes])if(current.getAttribute(attribute.name)!==attribute.value)current.setAttribute(attribute.name,attribute.value);
  if(current.matches('.composer-work-tabs')){patchComposerWorkTabs(current,next);return;}
  for(let index=0;index<next.childNodes.length;index++){
    const old=current.childNodes[index],fresh=next.childNodes[index];
    if(!old)current.appendChild(fresh.cloneNode(true));
    else if(old.nodeType!==fresh.nodeType||old.nodeName!==fresh.nodeName)old.replaceWith(fresh.cloneNode(true));
    else patchWorkbarNode(old,fresh);
  }
  while(current.childNodes.length>next.childNodes.length)current.lastChild.remove();
}

export function patchComposerWorkTabs(current,next) {
  const previous=new Map([...current.children].map(tab=>[tab.dataset.workTab,tab]));
  const focused=current.ownerDocument.activeElement,hadFocus=current.contains(focused),left=current.scrollLeft;
  let cursor=current.firstElementChild;
  for(const fresh of [...next.children]){
    const old=previous.get(fresh.dataset.workTab),tab=old||fresh;
    if(old)patchWorkbarNode(old,fresh);
    if(tab!==cursor)current.insertBefore(tab,cursor);else cursor=cursor.nextElementSibling;
    previous.delete(fresh.dataset.workTab);
  }
  for(const tab of previous.values())tab.remove();
  current.scrollLeft=left;
  if(hadFocus){
    // Moving a retained node can blur its focused button even though the node
    // remains connected; restore that control before considering a fallback.
    if(focused.isConnected&&!focused.disabled&&current.ownerDocument.activeElement!==focused)focused.focus({preventScroll:true});
    else if(!focused.isConnected)current.querySelector('[role=tab][aria-selected=true]:not(:disabled)')?.focus({preventScroll:true});
  }
}

// Video owns project state separately but uses the same native document tabs.
// Compare parsed nodes rather than raw markup and browser-serialized innerHTML.
export function paintComposerWorkbar(container,markup) {
  if(!container)return;
  const parsed=container.ownerDocument.createElement('div');parsed.innerHTML=markup;
  const next=parsed.firstElementChild,current=container.querySelector(':scope > [data-composer-workbar]');
  if(current&&next&&current.nodeName===next.nodeName)patchWorkbarNode(current,next);
  else container.replaceChildren(...parsed.childNodes);
}

export function renderWorkMode({id='',label='',iconName='image',active=false,attributes='',role='button'}={}) {
  const state=role==='tab'?`role="tab" aria-selected="${active}" tabindex="${active?0:-1}"`:`aria-pressed="${active}"`;
  return `<button type="button" class="composer-work-mode" data-work-mode="${workEscape(id)}" ${state} ${attributes} style="--composer-control-icon:url('${iconPath(iconName)}')"><span class="composer-work-mode-icon" aria-hidden="true">${renderIcon(iconName,{size:16})}</span><span>${workEscape(label)}</span></button>`;
}

export function renderWorkDialogs() {
  return `<dialog class="composer-work-dialog composer-saved-work-dialog" data-work-picker aria-label="${workEscape(workText('open'))}"><form method="dialog"><header><h2>${workEscape(workText('open'))}</h2>${action('dismiss','x',workText('cancel'))}</header><label class="composer-saved-work-search"><span class="sr-only">${workEscape(workText('search'))}</span>${renderIcon('search',{size:16})}<input type="search" data-work-query placeholder="${workEscape(workText('search'))}" aria-label="${workEscape(workText('search'))}"></label><div data-work-list-controls></div><div class="composer-work-dialog-list" data-work-list></div></form></dialog>
    <dialog class="composer-work-dialog" data-work-rename><form><header><h2>${workEscape(workText('rename'))}</h2></header><label class="field"><span>${workEscape(workText('name'))}</span><input data-work-name maxlength="160" required></label><footer><button type="button" class="button" data-work-action="dismiss">${workEscape(workText('cancel'))}</button><button class="button primary" type="submit">${workEscape(workText('confirm'))}</button></footer></form></dialog>`;
}

// Deleted records remain in storage for synchronization, outside the Open UI.
export function renderSavedWorkRow({id='',title='',saveKind='auto',date='',deleted=false,openAttributes='',deleteAttributes='',disabled=false,openDisabled=disabled,actionsHtml='',detail='',description}={}) {
  if(deleted)return '';
  const kind=saveKind==='manual'?'manual':'auto',label=title||workText('untitled');
  const metadata=`<span class="composer-saved-work-meta"><span class="composer-saved-work-badge" data-save-kind="${kind}">${workEscape(workText(kind==='manual'?'manualSaved':'autosaved'))}</span>${date?`<time>${workEscape(date)}</time>`:''}${detail?`<span>${workEscape(detail)}</span>`:''}</span>`;
  const contents=`${description?`<span class="composer-saved-work-description">${renderIcon(description.icon||'file',{size:15})}<span>${workEscape(description.metadata||'')}</span></span>`:''}<strong>${workEscape(label)}</strong>${description?.summary?`<span class="composer-saved-work-excerpt">${workEscape(description.summary)}</span>`:''}${metadata}`;
  const main=`<button type="button" class="composer-work-dialog-row composer-saved-work-open" ${openAttributes}${openDisabled?' disabled':''}>${contents}</button>`;
  const control=deleteAttributes&&renderComposerIconButton({icon:'trash-2',label:workText('deleteWork',{title:label}),disabled,attributes:deleteAttributes,className:'composer-control-bare composer-saved-work-delete'});
  return `<div class="composer-saved-work-row" data-saved-work="${workEscape(id)}">${main}<div class="composer-saved-work-actions">${control||''}${actionsHtml}</div></div>`;
}

export function renderSavedWorkControls() {
  return `<div class="composer-saved-work-controls"><p>${workEscape(workText('savedListHelp'))}</p></div>`;
}
