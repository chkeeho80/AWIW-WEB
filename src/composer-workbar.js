import { t } from '../shared/i18n.js';
import './locales/composer-work.js';
import { iconPath, renderIcon } from './icons.js';
import { renderComposerIconButton } from './composer-controls.js';
import {logicalRect,logicalViewport} from './ui-geometry.js';
import { escapeHtml } from '../shared/html-escape.js';

export const workText = (key, values) => t('composerWork.' + key, values);
export const workEscape = escapeHtml;
// Works saved under another language keep that language's default name; show
// the default in the current language so the open works read as one list.
const DEFAULT_TITLES=new Set(['Untitled work','이름 없는 작업']);
export const isDefaultWorkTitle=title=>!title||DEFAULT_TITLES.has(String(title).trim());
const tabTitle=title=>isDefaultWorkTitle(title)?workText('untitled'):title;
const action = (name, icon, label, attributes, disabled) => renderComposerIconButton({icon,label,disabled,className:'composer-control-bare',attributes:attributes || `data-work-action="${name}"`});

// Create pages show the work as one floating title pill; its menu holds the
// open works and the New/Open actions. Other workspaces lay the same menu out
// inline (display:contents), so their row keeps the tab strip.
// The work's ⋯ menu beside its title: one look and one behaviour for every Create screen. itemsHtml holds the screen's
// own menu items; bindWorkMoreMenu places the open list under its button and closes it on any click outside or on an item.
export function renderWorkMoreMenu({itemsHtml='',attributes=''}={}) {
  const label=escapeHtml(t('composerWork.more'));
  return `<details class="composer-work-more"${attributes?' '+attributes:''}><summary class="composer-work-more-button" aria-label="${label}" title="${label}"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/></svg></summary><div class="composer-work-more-menu" role="menu">${itemsHtml}</div></details>`;
}
// Whether the open work is saved, in the same words and place on every Create screen: phase is saved, pending or saving.
export const workSavedText=phase=>phase==='saved'?workText('savedShort'):phase==='pending'?workText('pendingShort'):phase==='saving'?workText('savingShort'):'';
export function renderWorkSaved(phase,shown=true) {
  const text=shown?workSavedText(phase):'';
  return `<span class="composer-work-saved" data-work-saved-text data-phase="${escapeHtml(phase)}"${text?'':' hidden'}>${escapeHtml(text)}</span>`;
}
export function bindWorkMoreMenu(host,{signal,itemSelector}={}) {
  host.addEventListener('toggle',event=>{const menu=event.target;if(!menu.matches?.('details.composer-work-more')||!menu.open)return;const box=logicalRect(menu.querySelector('summary')),list=menu.querySelector('.composer-work-more-menu'),width=logicalViewport(host.ownerDocument.defaultView).width;list.style.top=Math.round(box.bottom+6)+'px';list.style.right=Math.round(width-box.right)+'px';},{signal,capture:true});
  host.addEventListener('click',event=>{for(const menu of host.querySelectorAll('details.composer-work-more[open]'))if(!menu.contains(event.target)||(itemSelector&&event.target.closest(itemSelector)))menu.open=false;},{signal,capture:true});
}
export function renderComposerWorkbar({kind='',tabs=[],activeId='',modesHtml='',toolsHtml='',statusHtml='',newAttributes='',openAttributes='',tabAttributes,closeAttributes,disabled=false,titleLabel,activeTitle='',showNew=true,modesLeading=kind==='voice'}={}) {
  const modes=modesHtml?`<nav class="composer-work-modes" aria-label="${workEscape(workText('mode'))}">${modesHtml}</nav>`:'';
  const active=tabs.find(tab=>tab.id===activeId),pillTitle=active?tabTitle(active.title):activeTitle?tabTitle(activeTitle):(titleLabel||workText('works'));
  return `<header class="composer-workbench-toolbar composer-workbar" data-composer-workbar="${workEscape(kind)}">
    ${modesLeading?modes:''}
    <div class="cwb-work"><button type="button" class="cwb-pill" data-cwb-pill aria-haspopup="menu" aria-expanded="false" title="${workEscape(pillTitle)}"><span class="cwb-pill-title" data-cwb-title>${workEscape(pillTitle)}</span><svg class="cwb-caret" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 4.5 6 7.5 9 4.5"/></svg></button>${statusHtml?`<span class="cwb-status">${statusHtml}</span>`:''}
    <div class="cwb-menu" data-cwb-menu popover="auto"><p class="cwb-menu-label">${workEscape(titleLabel || workText('works'))}</p>
    <div class="composer-workbar-actions">${showNew?action('new','plus',workText('new'),newAttributes,disabled):''}${action('open','action-open-library',workText('open'),openAttributes,disabled)}</div>
    <div class="composer-work-tabs" role="tablist" aria-label="${workEscape(titleLabel || workText('works'))}">${tabs.map(tab => {
      const selected=tab.id===activeId, title=tabTitle(tab.title);
      return `<div class="composer-work-tab${selected?' is-active':''}" data-work-tab="${workEscape(tab.id)}"><button type="button" class="composer-work-tab-button" role="tab" aria-selected="${selected}" tabindex="${selected?0:-1}" title="${workEscape(title)}" ${tabAttributes?.(tab.id) || `data-work-action="activate" data-work-id="${workEscape(tab.id)}"`}${disabled?' disabled':''}>${workEscape(title)}</button>${tab.closable===false?'<span class="composer-work-tab-placeholder" aria-hidden="true"></span>':action('close','x',workText('close',{title}),closeAttributes?.(tab.id) || `data-work-action="close" data-work-id="${workEscape(tab.id)}"`,disabled)}</div>`;
    }).join('')}</div></div></div>
    ${modesLeading?'':modes}<div class="composer-workbar-tools">${toolsHtml}</div>
  </header>`;
}

// Pages that patch only the tabs still keep the pill's title current.
export function syncComposerWorkPill(bar,next) {
  const title=bar?.querySelector('[data-cwb-title]'),fresh=next?.querySelector('[data-cwb-title]');
  if(!title||!fresh)return;
  if(title.textContent!==fresh.textContent)title.textContent=fresh.textContent;
  const pill=title.closest('[data-cwb-pill]');if(pill&&pill.title!==fresh.textContent)pill.title=fresh.textContent;
}

// One document listener serves every workbar: the pill opens its menu under
// itself, and choosing a work or an action closes it.
function placeWorkMenu(pill,menu) {
  // Placed in the page's own pixels: the box is divided by the page zoom of large screens.
  const box=logicalRect(pill);
  menu.style.left=Math.round(box.left)+'px';menu.style.top=Math.round(box.bottom+8)+'px';
}
if(typeof document!=='undefined'&&!globalThis.__awiwWorkPill){
  globalThis.__awiwWorkPill=true;
  document.addEventListener('click',event=>{
    const pill=event.target.closest?.('[data-cwb-pill]');
    if(pill){
      const menu=pill.closest('.cwb-work')?.querySelector('[data-cwb-menu]');if(!menu?.showPopover)return;
      if(menu.matches(':popover-open')){menu.hidePopover();return;}
      placeWorkMenu(pill,menu);menu.showPopover();return;
    }
    const menu=event.target.closest?.('[data-cwb-menu]');
    if(menu&&menu.matches(':popover-open')&&event.target.closest('button')&&!event.target.closest('.composer-work-tab .composer-icon-button'))setTimeout(()=>{if(menu.isConnected&&menu.matches(':popover-open'))menu.hidePopover();},0);
  });
  document.addEventListener('toggle',event=>{
    const menu=event.target;if(!menu?.matches?.('[data-cwb-menu]'))return;
    menu.closest('.cwb-work')?.querySelector('[data-cwb-pill]')?.setAttribute('aria-expanded',String(event.newState==='open'));
  },true);
}

// Readiness and save-state paints update the existing controls. Recreating even
// identical tabs interrupts focus, pointer clicks and decoded icon images.
function patchWorkbarNode(current,next) {
  if(current.nodeType===3){if(current.nodeValue!==next.nodeValue)current.nodeValue=next.nodeValue;return;}
  // The open menu's position and the pill's expanded state live on the page.
  const kept=current.matches('[data-cwb-menu]')?'style':current.matches('[data-cwb-pill]')?'aria-expanded':'';
  for(const attribute of [...current.attributes])if(attribute.name!==kept&&!next.hasAttribute(attribute.name))current.removeAttribute(attribute.name);
  for(const attribute of [...next.attributes])if(attribute.name!==kept&&current.getAttribute(attribute.name)!==attribute.value)current.setAttribute(attribute.name,attribute.value);
  if(current.matches('.composer-work-tabs')){patchComposerWorkTabs(current,next);return;}
  for(let index=0;index<next.childNodes.length;index++){
    const old=current.childNodes[index],fresh=next.childNodes[index];
    if(!old)current.appendChild(fresh.cloneNode(true));
    else if(old.nodeType!==fresh.nodeType||old.nodeName!==fresh.nodeName)old.replaceWith(fresh.cloneNode(true));
    else patchWorkbarNode(old,fresh);
  }
  // A work-specific accessory is mounted after the toolbar by its owner.
  for(let i=current.childNodes.length-1;i>=next.childNodes.length;i--){
    const child=current.childNodes[i];
    if(!child.hasAttribute?.('data-work-accessory'))child.remove();
  }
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
