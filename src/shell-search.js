import { t } from './i18n.js';
import { categories, categoryName, leafName } from './shell-navigation.js';
import { renderIcon } from './icons.js';

const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const identifier=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,200}$/.test(value);

export function shellSearchDestinations(query='') {
  const needle=String(query).trim().toLocaleLowerCase();
  return categories.flatMap(category=>category.leaves.filter(leaf=>!leaf[3]?.hidden).map(leaf=>({route:category.id+'/'+leaf[0],title:leafName(leaf),category:categoryName(category)})))
    .filter(row=>!needle||(row.title+' '+row.category+' '+row.route).toLocaleLowerCase().includes(needle)).slice(0,12);
}

// The command palette is a bounded reader of existing owners, not another
// asset index. Navigation never changes the selected work or starts a task.
export function createShellSearch({doc=document,navigate,openMedia,fetcher=(...args)=>fetch(...args)}={}) {
  const win=doc.defaultView,sidebar=doc.querySelector('#sidebar'),nav=doc.querySelector('#navigation');
  const trigger=doc.createElement('button');trigger.type='button';trigger.className='sidebar-search';trigger.dataset.shellSearchOpen='';
  sidebar.insertBefore(trigger,nav);
  const dialog=doc.createElement('dialog');dialog.className='shell-command-dialog';dialog.setAttribute('aria-labelledby','shell-search-title');
  dialog.innerHTML=`<form method="dialog"><header><h2 id="shell-search-title"></h2><button class="button" value="close" aria-label="${esc(t('shell.closePanel'))}">${renderIcon('x',{size:18})}</button></header><label class="shell-command-query">${renderIcon('search')}<input type="search" autocomplete="off" data-shell-search-query></label><div class="shell-command-results" data-shell-search-results aria-live="polite"></div></form>`;
  doc.body.append(dialog);const input=dialog.querySelector('input'),results=dialog.querySelector('[data-shell-search-results]');
  let timer,request,serial=0,assets=[],disposed=false;
  function refresh(){trigger.innerHTML=renderIcon('search',{size:17})+`<span>${esc(t('shell.searchShort'))}</span><kbd>Ctrl K</kbd>`;trigger.setAttribute('aria-label',t('shell.searchNavigate'));dialog.querySelector('h2').textContent=t('shell.searchNavigate');input.placeholder=t('shell.searchHint');input.setAttribute('aria-label',t('shell.searchHint'));}
  function paint(){
    const rows=shellSearchDestinations(input.value);
    const destinations=rows.length?`<h3>${esc(t('shell.searchWorkspaces'))}</h3>${rows.map(row=>`<a class="shell-command-result" href="#${esc(row.route)}" data-shell-search-route="${esc(row.route)}">${renderIcon('move-right',{size:17})}<span>${esc(row.title)}<small>${esc(row.category)}</small></span></a>`).join('')}`:'';
    const media=assets.length?`<h3>${esc(t('shell.searchAssets'))}</h3>${assets.map(row=>`<button type="button" class="shell-command-result" data-shell-search-asset="${esc(row.id)}" data-media-type="${esc(row.mediaType)}">${row.mediaType==='audio'?renderIcon('music',{size:26}):`<img src="/api/gallery/images/${encodeURIComponent(row.id)}/thumbnail" alt="" loading="lazy">`}<span>${esc(row.name||row.file)}<small>${esc([row.format,row.width&&row.height?row.width+' × '+row.height:''].filter(Boolean).join(' · '))}</small></span></button>`).join('')}`:'';
    results.innerHTML=destinations+media||`<p class="shell-command-empty">${esc(t('shell.searchNoResults'))}</p>`;
  }
  async function search(){
    const own=++serial;request?.abort();assets=[];paint();const query=input.value.trim();if(query.length<2)return;
    request=new win.AbortController();
    try{const response=await fetcher('/api/gallery/images?'+new URLSearchParams({q:query,mediaType:'all',limit:'8',offset:'0'}),{signal:request.signal});if(!response.ok)return;const data=await response.json();if(disposed||own!==serial||!dialog.open)return;assets=(data.items||[]).filter(row=>identifier(row.id)&&['image','video','audio'].includes(row.mediaType)).slice(0,8);paint();}catch{/* Local routes remain usable if the media index is unavailable. */}
  }
  function open(){if(disposed||dialog.open)return;refresh();input.value='';assets=[];paint();dialog.showModal();input.focus();}
  const keydown=event=>{if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='k'){event.preventDefault();open();}};
  trigger.addEventListener('click',open);doc.addEventListener('keydown',keydown);
  input.addEventListener('input',()=>{win.clearTimeout(timer);request?.abort();serial++;assets=[];paint();timer=win.setTimeout(search,240);});
  dialog.querySelector('form').addEventListener('submit',event=>{if(doc.activeElement!==input)return;event.preventDefault();results.querySelector('a,button')?.click();});
  input.addEventListener('keydown',event=>{if(event.key==='ArrowDown'){event.preventDefault();results.querySelector('a,button')?.focus();}});
  dialog.addEventListener('close',()=>{win.clearTimeout(timer);request?.abort();serial++;trigger.focus({preventScroll:true});});
  dialog.addEventListener('click',event=>{
    const route=event.target.closest('[data-shell-search-route]'),asset=event.target.closest('[data-shell-search-asset]');
    if(route){event.preventDefault();dialog.close();navigate(route.dataset.shellSearchRoute);}
    if(asset){dialog.close();openMedia?.(asset.dataset.shellSearchAsset,{mediaType:asset.dataset.mediaType});}
    if(event.target===dialog){const r=dialog.getBoundingClientRect();if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)dialog.close();}
  });
  refresh();return{refresh,open,dispose(){disposed=true;win.clearTimeout(timer);request?.abort();doc.removeEventListener('keydown',keydown);trigger.remove();dialog.remove();}};
}
