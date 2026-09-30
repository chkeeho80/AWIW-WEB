import { t } from './i18n.js';
import { prototypeOption as optionLabel } from './locales/prototype.js';
const tr = (key, values) => t(`prototype.${key}`, values);

import {models,gallery,statuses,modelGroups} from './data.js';

export function createAssets({icon,escapeHtml:esc,toast,navigate,openPrompt}) {
  const state={models:{query:'',group:'all',status:'all',base:'all',folder:'all',scope:'classification',view:'grid',selected:null,sort:'recent'},gallery:{query:'',folder:'all',metadata:'all',view:'grid',selected:null,sort:'recent'},detailTab:'Generation'};
  let root,leaf='models',lastWidth=innerWidth>=1280;
  const entries=()=>leaf==='models'?models:gallery;
  const current=()=>state[leaf];
  const option=(value,label,selected)=>'<option value="'+esc(value)+'" '+(value===selected?'selected':'')+'>'+esc(optionLabel(label))+'</option>';
  const chips=values=>'<div class="tag-list">'+values.map(v=>'<span>'+esc(v)+'</span>').join('')+'</div>';
  const facts=values=>'<dl class="facts">'+values.map(([k,v])=>'<div><dt>'+esc(optionLabel(k))+'</dt><dd>'+esc(v??'—')+'</dd></div>').join('')+'</dl>';
  function filtered(){
    const s=current(),q=s.query.toLocaleLowerCase();
    return entries().filter(a=>(a.name+' '+(a.file||'')+' '+a.tags.join(' ')).toLocaleLowerCase().includes(q)&&(s.folder==='all'||a.folder===s.folder)&&(leaf==='gallery'?(s.metadata==='all'||(s.metadata==='with'?a.metadata!=='None':a.metadata==='None')):(s.group==='all'||a.group===s.group)&&(s.status==='all'||a.status===s.status)&&(s.base==='all'||a.base===s.base))).sort((a,b)=>s.sort==='name'?a.name.localeCompare(b.name):0);
  }
  function rail(){
    const s=current(),folders=[...new Set(entries().map(a=>a.folder))];
    if(leaf==='gallery')return ("<div class=\"panel-title\"><h2>" + tr('folders') + "</h2>")+icon('folder')+'</div><div class="scope-options">'+[['all',tr('allImages')],...folders.map(f=>[f,f])].map(([id,name])=>'<button data-a-folder="'+id+'" aria-pressed="'+(s.folder===id)+'">'+esc(name)+'<span>'+(id==='all'?gallery.length:gallery.filter(a=>a.folder===id).length)+'</span></button>').join('')+("</div><div class=\"rail-footnote\">" + tr('galleryFoldersNote') + "<br>ComfyUI output / input</div>");
    return '<div class="segmented"><button data-a-scope="classification" aria-pressed="'+(s.scope==='classification')+("\">" + tr('classification') + "</button><button data-a-scope=\"folders\" aria-pressed=\"")+(s.scope==='folders')+("\">" + tr('folders') + "</button></div><div class=\"scope-options\">")+(s.scope==='classification'?modelGroups.map(([id,name])=>'<button data-a-group="'+id+'" aria-pressed="'+(s.group===id)+'">'+esc(optionLabel(name))+'<span>'+(id==='all'?models.length:models.filter(a=>a.group===id).length)+'</span></button>').join(''):[['all',tr('allFolders')],...folders.map(f=>[f,f])].map(([id,name])=>'<button data-a-folder="'+id+'" aria-pressed="'+(s.folder===id)+'">'+esc(name)+'<span>'+(id==='all'?models.length:models.filter(a=>a.folder===id).length)+'</span></button>').join(''))+("</div><div class=\"rail-footnote\">" + tr('modelFoldersNote') + "</div>");
  }
  function cards(){
    const s=current(),items=filtered();
    if(!items.length)return '<div class="empty-state">'+icon('search')+("<h2>" + tr('noItems') + "</h2><p>" + tr('changeFilters') + "</p><button class=\"button\" data-a-action=\"reset\">" + tr('resetFilters') + "</button></div>");
    return items.map(a=>'<article class="asset-card '+(s.selected===a.id?'selected':'')+'"><button class="asset-cover" data-a-select="'+a.id+'" aria-label="'+esc(tr('detailFor',{name:a.name}))+'" aria-pressed="'+(s.selected===a.id)+'">'+(a.image?'<img class="asset-image" src="/public/media/'+a.image+'" alt="" width="800" height="600" loading="lazy">':'<span class="no-preview">'+icon('box')+'<span>'+esc(a.kind)+("</span><small>" + tr('noPreview') + "</small></span>"))+'<span class="asset-kind">'+esc(a.kind||a.metadata)+'</span><span class="selection-indicator">'+icon('check')+'</span></button><div class="asset-card-details"><button class="asset-name" data-a-select="'+a.id+'">'+esc(a.name)+'</button><div class="asset-meta"><span>'+esc(a.base||a.dimensions)+'</span><span>'+esc(a.size)+'</span></div><div class="card-state '+(a.status==='missing'?'warning':'')+'">'+(leaf==='models'?esc(optionLabel(a.statusLabel)):a.workflow?'Comfy workflow · Generation data':tr('noGeneration'))+'</div></div></article>').join('');
  }
  function selection(){
    const a=entries().find(a=>a.id===current().selected);if(!a)return '';
    const heading='<div class="inspector-top"><span>'+ tr(leaf==='models'?'modelDetails':'imageDetails')+("</span><button class=\"icon-button\" data-a-action=\"close\" aria-label=\"" + tr('closeDetails') + "\">")+icon('x')+'</button></div>';
    const preview=a.image?'<button class="inspector-image" data-a-preview="'+a.id+("\" aria-label=\"" + tr('enlargeImage') + "\"><img src=\"/public/media/")+a.image+'" alt="'+esc(a.name)+'"><span>'+icon('arrow-up-right')+tr('preview')+'</span></button>':'<div class="no-preview detail-no-preview">'+icon('box')+(tr('noPreview') + "</div>");
    let body='<div class="inspector-body"><span class="eyebrow">'+(leaf==='models'?esc(a.kind):'GALLERY')+(tr('sampleSuffix') + "</span><h2>")+esc(a.name)+'</h2>';
    if(leaf==='models'){
      body+='<span class="status-pill '+(a.status==='missing'?'warning':'')+'">'+esc(optionLabel(a.statusLabel))+'</span><p class="inspector-summary">'+esc(a.summary)+'</p>'+chips(a.tags)+facts([['Base model',a.base],['Version',a.version],['Format',a.format],['Filename',a.file],['Folder',a.folder],['Size',a.size],['Modified','2026. 09. 22'+tr('sampleSuffix')],['SHA-256',a.hash]]);
      body+=("<div class=\"detail-section\"><h3>" + tr('triggerWords') + "</h3><p class=\"inspector-prompt\">")+esc(a.trigger||tr('noTriggers'))+'</p>'+(a.trigger?'<button class="button small-button" data-a-action="triggers">'+icon('feather')+(tr('useCompose') + "</button>"):'')+("</div><div class=\"detail-section\"><h3>" + tr('civitaiInfo') + "</h3><p class=\"small muted\">")+(a.status==='matched'?("Creator · Model ID · Version ID · File ID · AIR<br>" + tr('civitaiFieldsNote')):tr('externalMetadataNote'))+'</p><button class="button" data-a-action="civitai">'+icon('search')+'Civitai Search</button></div><div class="detail-section"><h3>'+tr('relatedImages')+' <span>'+a.related.length+'</span></h3><div class="related-images">'+a.related.map(id=>{const g=gallery.find(i=>i.id===id);return '<button data-a-related="'+id+'" aria-label="'+esc(tr('openName',{name:g.name}))+'"><img src="/public/media/'+g.image+'" alt="'+esc(g.name)+'"></button>';}).join('')+'</div>'+(a.related.length?'':("<p class=\"small muted\">" + tr('noRelatedImages') + "</p>"))+'</div>';
    }else{
      body+='<div class="detail-tabs segmented">'+['Generation','Models','File'].map(t=>'<button data-a-tab="'+t+'" aria-pressed="'+(state.detailTab===t)+'">'+esc(optionLabel(t))+'</button>').join('')+'</div>';
      if(state.detailTab==='Generation'){
        if(a.metadata==='None')body+=("<p class=\"notice\">" + tr('noGenerationHelp') + "</p>");
        else body+=("<div class=\"detail-section\"><h3>" + tr('positive') + "</h3><p class=\"inspector-prompt\">")+esc(a.positive)+("</p><h3>" + tr('negative') + "</h3><p class=\"inspector-prompt\">")+esc(a.negative)+'</p><button class="button" data-a-action="prompt">'+icon('feather')+(tr('editCompose') + "</button></div>")+facts([['Steps',a.steps],['CFG',a.cfg],['Sampler',a.sampler],['Scheduler',a.scheduler],['Seed',a.seed]])+'<button class="button" data-a-action="workflow">'+icon('workflow')+'Comfy Workspace</button>';
      }
      if(state.detailTab==='Models')body+=("<p class=\"small muted\">" + tr('modelRelationNote') + "</p>")+a.modelIds.map(id=>{const m=models.find(m=>m.id===id);return '<button class="relation-row" data-a-related="'+id+'">'+icon('box')+'<span><strong>'+esc(m.name)+'</strong><small>'+m.kind+(" · " + tr('exactMatchSample') + "</small></span>")+icon('chevron-right')+'</button>';}).join('')+(a.modelIds.length?'':("<p class=\"notice\">" + tr('noRelatedModels') + "</p>"));
      if(state.detailTab==='File')body+=facts([['Filename',a.name],['Folder',a.folder],['Dimensions',a.dimensions],['Size',a.size],['Metadata',a.metadata],['Comfy workflow',a.workflow?tr('presentSample'):tr('absent')]])+("<button class=\"button\" disabled>" + tr('manageOriginal') + "</button>");
      body+='<div class="detail-section"><button class="button" data-a-action="studio">'+icon('image')+(tr('viewStudio') + "</button><p class=\"small muted\">" + tr('studioNavigationNote') + "</p></div>");
    }
    return heading+preview+body+'</div>';
  }
  function render(requestedLeaf){
    leaf=requestedLeaf==='gallery'?'gallery':'models';const s=current();
    return '<div class="assets-top-actions"><span class="sample-label">'+tr(leaf==='models'?'sampleModelsCount':'sampleImagesCount',{count:entries().length})+'</span><div class="toolbar"><button class="button" data-a-action="folders">'+icon('folder')+(tr('manageFolders') + "</button>")+(leaf==='models'?("<button class=\"button\" disabled>" + tr('civitaiSync') + "</button>"):'')+'<button class="button" disabled>'+icon('rotate-ccw')+tr('rescan')+'</button></div></div><div class="asset-browser"><aside class="scope-rail">'+rail()+'</aside><div class="asset-results"><div class="library-tools"><label class="search-field">'+icon('search')+'<input type="search" id="asset-query" aria-label="'+tr(leaf==='models'?'searchModels':'searchImages')+'" placeholder="'+tr('searchAssetsPlaceholder')+'" value="'+esc(s.query)+("\"></label><div class=\"view-switch\"><button class=\"icon-button\" data-a-view=\"grid\" aria-label=\"" + tr('gridView') + "\" aria-pressed=\"")+(s.view==='grid')+'">'+icon('grid-2x2')+("</button><button class=\"icon-button\" data-a-view=\"list\" aria-label=\"" + tr('listView') + "\" aria-pressed=\"")+(s.view==='list')+'">'+icon('list')+'</button></div></div><div class="asset-filter-row">'+(leaf==='models'?("<label>" + tr('baseModel') + "<select data-a-filter=\"base\" aria-label=\"Base model\">")+option('all','All base models',s.base)+[...new Set(models.map(m=>m.base))].map(v=>option(v,v,s.base)).join('')+(("</select></label><label>" + tr('status') + "<select data-a-filter=\"status\" aria-label=\"") + tr('modelStatus') + "\">")+statuses.map(([id,name])=>option(id,name,s.status)).join('')+'</select></label>':("<label>" + tr('metadata') + "<select data-a-filter=\"metadata\" aria-label=\"Metadata\">")+[['all',tr('allImages')],['with','With generation data'],['without','No generation data']].map(([id,name])=>option(id,name,s.metadata)).join('')+'</select></label>')+(("<label>" + tr('sort') + "<select data-a-filter=\"sort\" aria-label=\"") + tr('sort') + "\">")+option('recent',tr('recentFirst'),s.sort)+option('name',tr('byName'),s.sort)+'</select></label></div><div class="results-meta"><span id="asset-count">'+tr('itemCount',{count:filtered().length})+("</span><span>" + tr('inspectStatus') + "</span></div><div id=\"asset-grid\" class=\"asset-grid ")+(s.view==='list'?'list-view':'')+'">'+cards()+("</div></div><aside id=\"detail-inline\" class=\"asset-inspector v2-inspector\" aria-label=\"" + tr('assetDetails') + "\" ")+(!s.selected||innerWidth<1280?'hidden':'')+'>'+selection()+("</aside></div><dialog class=\"asset-detail-dialog\" aria-label=\"" + tr('assetDetails') + "\" id=\"asset-dialog\">")+(innerWidth<1280?selection():'')+(("</dialog><dialog class=\"folders-dialog about-dialog\" id=\"folders-dialog\" aria-labelledby=\"folders-title\"><div class=\"panel-title\"><h2 id=\"folders-title\">" + tr('folderManagement') + "</h2><button class=\"icon-button\" data-a-action=\"close-folders\" aria-label=\"") + tr('closeFolders') + "\">")+icon('x')+("</button></div><p>" + tr('folderManagementNote') + "</p>")+[...new Set(entries().map(a=>a.folder))].map(f=>'<div class="folder-example">'+icon('folder')+'<span><strong>'+esc(f)+'</strong><small>'+tr('exampleItemsCount',{count:entries().filter(a=>a.folder===f).length})+"</small></span></div>").join('')+'<div class="toolbar"><button class="button" disabled>'+icon('plus')+((tr('addFolder')+"</button><button class=\"button\" disabled>" + tr('rescan') + "</button><button class=\"button\" disabled>" + tr('removeFolder') + "</button></div><p class=\"notice\">") + tr('folderConnectionNote') + "</p></dialog>");
  }
  function refresh(focus){
    if(!root?.isConnected)return;root.innerHTML=render(leaf);mount(root,leaf);
    if(focus)root.querySelector(focus)?.focus({preventScroll:true});
  }
  function updateCards(){
    root.querySelector('#asset-grid').innerHTML=cards();root.querySelector('#asset-count').textContent=tr('itemCount',{count:filtered().length});
  }
  function mount(element,requestedLeaf){
    root=element;leaf=requestedLeaf;root.querySelector('.asset-browser').classList.toggle('has-detail',!!current().selected&&innerWidth>=1280);
    const d=root.querySelector('#asset-dialog');
    if(current().selected&&innerWidth<1280){d.showModal();d.querySelector('[data-a-action="close"]')?.focus();}
    d.addEventListener('close',()=>{if(root?.isConnected&&current().selected){const id=current().selected;current().selected=null;refresh('[data-a-select="'+id+'"]');}});
    root.oninput=e=>{if(e.target.id==='asset-query'){current().query=e.target.value;updateCards();}};
    root.onchange=e=>{if(e.target.dataset.aFilter){current()[e.target.dataset.aFilter]=e.target.value;updateCards();}};
    root.onclick=e=>{
      const t=e.target.closest('button');if(!t)return;
      if(t.dataset.aSelect){current().selected=t.dataset.aSelect;state.detailTab='Generation';refresh('[data-a-select="'+t.dataset.aSelect+'"]');}
      if(t.dataset.aScope){current().scope=t.dataset.aScope;current().folder='all';current().group='all';refresh();}
      if(t.dataset.aGroup){current().group=t.dataset.aGroup;refresh();}
      if(t.dataset.aFolder){current().folder=t.dataset.aFolder;refresh();}
      if(t.dataset.aView){current().view=t.dataset.aView;refresh('[data-a-view="'+t.dataset.aView+'"]');}
      if(t.dataset.aTab){state.detailTab=t.dataset.aTab;refresh('[data-a-tab="'+t.dataset.aTab+'"]');}
      if(t.dataset.aRelated) { if(models.some(m=>m.id===t.dataset.aRelated))toast(tr('sampleModelRelation')); else open(t.dataset.aRelated); }
      if(t.dataset.aPreview){
        const a=entries().find(a=>a.id===t.dataset.aPreview),preview=document.querySelector('#preview-dialog');
        preview.innerHTML=("<div class=\"preview-dialog-top\"><div><span class=\"eyebrow\">" + tr('layoutImage') + "</span><h2 id=\"preview-title\">")+esc(a.name)+("</h2></div><button class=\"icon-button\" data-action=\"close-preview\" aria-label=\"" + tr('closePreview') + "\">")+icon('x')+'</button></div><img class="full-preview" src="/public/media/'+a.image+'" alt="'+esc(a.name)+'">';preview.showModal();
      }
      const a=entries().find(a=>a.id===current().selected);
      switch(t.dataset.aAction){
        case 'close':{const id=current().selected;current().selected=null;refresh('[data-a-select="'+id+'"]');break;}
        case 'reset':Object.assign(current(),{query:'',group:'all',status:'all',base:'all',folder:'all',metadata:'all'});refresh();break;
        case 'folders':root.querySelector('#folders-dialog').showModal();break;
        case 'close-folders':root.querySelector('#folders-dialog').close();break;
        case 'triggers':openPrompt({positive:a.trigger,negative:'',source:a.name+' · Trigger words'});break;
        case 'prompt':openPrompt({positive:a.positive,negative:a.negative,source:a.name});break;
        case 'civitai':navigate('civitai/search');break;
        case 'workflow':navigate('comfy/workspace');break;
        case 'studio':navigate('civitai/studio');break;
      }
    };
  }
  function open(id){
    const target=models.some(a=>a.id===id)?'models':gallery.some(a=>a.id===id)?'gallery':null;if(!target)return;
    Object.assign(state[target],{query:'',group:'all',status:'all',base:'all',folder:'all',metadata:'all'});
    state[target].selected=id;state.detailTab='Generation';navigate('assets/'+target);
  }
  window.addEventListener('resize',()=>{const wide=innerWidth>=1280;if(wide!==lastWidth){lastWidth=wide;if(root?.isConnected)refresh();}});
  return {render,mount,open};
}
