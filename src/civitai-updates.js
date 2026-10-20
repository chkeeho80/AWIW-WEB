import { UPDATE_NEW_WINDOW } from './civitai-update-labels.js';
import { createCivitaiUpdatesViews } from './civitai-updates-view.js';
import { createWorkbenchRegionPanel } from './workbench-region-panel.js';
import { getLocale } from './i18n.js';

const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function createCivitaiUpdates({escapeHtml=escape,now=Date.now,scheduleTask=setTimeout,cancelTask=clearTimeout}={}) {
  const state={source:'all',query:'',type:'',tag:'',catalog:{items:[],sources:[],counts:{},facets:{tags:[],types:[]}},selected:'',detail:null,error:'',detailError:'',loading:true,refreshing:false,reading:false,focused:false,sourcesOpen:false};
  const detailCache=new Map(),parts=new Map();
  let root,events,requests,catalogRequest,detailRequest,generation=0,poll,searchTimer,detailSequence=0,catalogSequence=0,pollFailures=0,ratingKey='',freshnessTimer;
  const identity=item=>item.source+':'+item.id;
  const regionOptions={prefix:'civitai',storagePrefix:'awiw.civitai-region'};
  const sourcesPanel=createWorkbenchRegionPanel({...regionOptions,key:'updates-sources',label:()=>getLocale()==='ko'?'출처와 검색':'Sources & search',defaultWidth:224,min:184,max:360,maxRatio:.4,breakpoint:1101});
  const listPanel=createWorkbenchRegionPanel({...regionOptions,key:'updates-list',label:()=>getLocale()==='ko'?'업데이트':'Updates',defaultWidth:400,min:260,max:620,maxRatio:.6});
  async function api(route='',body,{controller=new AbortController()}={}) {
    const parent=requests?.signal,abort=()=>controller.abort(parent.reason);
    if(parent?.aborted)abort();else parent?.addEventListener('abort',abort,{once:true});
    try {
      const response=await fetch('/api/civitai/updates'+route,{signal:controller.signal,...(body?{method:'POST',headers:{'Content-Type':'application/json','X-AWIW-Request':'1'},body:JSON.stringify(body)}:{})});
      const data=await response.json();if(!response.ok)throw new Error(data.error?.message||data.message||response.statusText);return data;
    } finally {parent?.removeEventListener('abort',abort);}
  }
  const {render,views,layoutClass}=createCivitaiUpdatesViews({state,escapeHtml,now,sourcesPanel,listPanel});
  function restoreLayoutFocus(){
    const focused=Boolean(state.focused&&state.selected);
    root.querySelector('.cu-workspace')?.classList.toggle('reading-focus',focused);
    for(const key of ['updates-sources','updates-list']){const panel=root.querySelector(`[data-civitai-region-key="${key}"]`);if(panel)panel.hidden=focused;}
    // A full-width timeline is not a resized side pane. Disable its splitter
    // until the article is open so the measured full width cannot replace it.
    const rail=root.querySelector('[data-civitai-region-key="updates-list"] .civitai-region-rail');
    if(rail)rail.hidden=!state.selected;
  }
  function repaint({resetList=false,resetReader=false,preserveReader=false}={}) {
    if(!root?.isConnected)return;
    if(!state.selected&&listPanel.isCollapsed())listPanel.setCollapsed(false);
    const active=globalThis.document?.activeElement;
    const field=active&&root.contains?.(active)&&active.matches?.('.cu-filters input')?{value:active.value,start:active.selectionStart,end:active.selectionEnd}:null;
    const focusedHeader=active&&root.contains(active)&&active.matches?.('.panel-header-toggle')?active.closest('[data-civitai-region-key]')?.dataset.civitaiRegionKey:null;
    const view=views(),layout=root.querySelector('.cu-layout');
    if(!layout){root.innerHTML=render();parts.clear();restoreLayoutFocus();sourcesPanel.restore(root);listPanel.restore(root);return;}
    layout.className=layoutClass();
    restoreLayoutFocus();
    for(const [name,html] of Object.entries(view)) {
      const element=root.querySelector(`[data-cu-part="${name}"]`);if(!element)continue;
      if(name==='reader')element.hidden=!state.selected;
      if(name==='reader'&&preserveReader&&parts.has(name)){
        const focus=element.querySelector('[data-cu-action="focus"]');
        if(focus){focus.textContent=getLocale()==='ko'?(state.focused?'타임라인 표시':'읽기에 집중'):(state.focused?'Show timeline':'Focus reading');focus.setAttribute('aria-pressed',String(state.focused));}
        parts.set(name,html);continue;
      }
      const scrollName=name==='list'?'list':name==='reader'?'reader':null,scroll=scrollName?element.querySelector(`[data-cu-scroll="${scrollName}"]`):null;
      const position=scroll?.scrollTop||0;
      if(parts.get(name)!==html){
        element.innerHTML=html;
        parts.set(name,html);const next=scrollName?element.querySelector(`[data-cu-scroll="${scrollName}"]`):null;if(next)next.scrollTop=position;
      }
      if((name==='list'&&resetList)||(name==='reader'&&resetReader)){const next=element.querySelector(`[data-cu-scroll="${scrollName}"]`);if(next)next.scrollTop=0;}
    }
    if(field){const replacement=root.querySelector('.cu-filters input');if(replacement&&replacement!==active){replacement.value=field.value;replacement.focus({preventScroll:true});replacement.setSelectionRange(field.start,field.end);}}
    sourcesPanel.restore(root);listPanel.restore(root);
    if(focusedHeader&&!active.isConnected){const replacement=root.querySelector(`[data-civitai-region-key="${focusedHeader}"] .panel-header-toggle`);if(replacement&&!replacement.closest('[hidden]'))replacement.focus({preventScroll:true});}
  }
  function closeDetail(){detailSequence++;detailRequest?.abort();state.selected='';state.detail=null;state.reading=false;state.detailError='';state.focused=false;}
  function invalidateCatalog(){catalogSequence++;catalogRequest?.abort();cancelTask(poll);}
  function scheduleFreshness() {
    cancelTask(freshnessTimer);
    const time=now(),boundaries=state.catalog.items.flatMap(item=>[Date.parse(item.publishedAt),Date.parse(item.publishedAt)+UPDATE_NEW_WINDOW]).filter(value=>Number.isFinite(value)&&value>time);
    if(root&&boundaries.length)freshnessTimer=scheduleTask(()=>{repaint();scheduleFreshness();},Math.min(2147483647,Math.max(1,Math.min(...boundaries)-time)));
  }
  function schedulePoll({retry=false}={}) {
    cancelTask(poll);
    if(root&&pollFailures<=3&&state.catalog.sources.some(s=>s.archivePending||s.status==='refreshing')) {
      poll=scheduleTask(()=>load(false),retry?1800*2**pollFailures:1800);
    }
  }
  async function load(autoRefresh=false,{resetList=false}={}) {
    invalidateCatalog();const current=generation,sequence=catalogSequence,controller=new AbortController();catalogRequest=controller;
    try {
      const catalog=await api('?'+new URLSearchParams({source:state.source,q:state.query,type:state.type,tag:state.tag}),undefined,{controller});
      if(current!==generation||sequence!==catalogSequence)return;
      state.catalog=catalog;state.loading=false;state.error='';pollFailures=0;
      const selected=catalog.items.find(item=>identity(item)===state.selected);
      if(state.selected&&!selected)closeDetail();
      const refreshSelected=selected&&state.detail?.item&&(state.detail.item.updatedAt!==selected.updatedAt||state.detail.item.bodyFetchedAt!==selected.bodyFetchedAt);
      repaint({resetList});schedulePoll();scheduleFreshness();
      if(refreshSelected&&!state.reading)read(state.selected,false,true);
      if(autoRefresh&&catalog.sources.some(s=>s.stale)&&!state.refreshing)refresh('all',false);
    }catch(error){if(current!==generation||sequence!==catalogSequence||error.name==='AbortError')return;state.error=error.message;state.loading=false;pollFailures++;repaint();schedulePoll({retry:true});}
  }
  async function refresh(source='all',force=true) {
    if(state.refreshing)return;const current=generation;state.refreshing=true;state.error='';repaint();
    try{await api('/refresh',{source,force});if(current===generation)await load();}catch(error){if(current===generation&&error.name!=='AbortError')state.error=error.message;}finally{if(current===generation){state.refreshing=false;repaint();}}
  }
  async function read(selected,force=false,revalidate=false) {
    detailRequest?.abort();
    const current=generation,sequence=++detailSequence,changed=state.selected!==selected,cached=detailCache.get(selected),summary=state.catalog.items.find(item=>identity(item)===selected);
    if(changed){state.detail=cached||null;}
    state.selected=selected;state.detailError='';
    if(!force&&!revalidate&&cached&&summary&&cached.item.updatedAt===summary.updatedAt&&cached.item.bodyFetchedAt===summary.bodyFetchedAt&&!summary.bodyStale){state.detail=cached;state.reading=false;repaint({resetReader:changed});return;}
    const controller=new AbortController();detailRequest=controller;state.reading=true;repaint({resetReader:changed});
    const [source,id]=selected.split(':');
    try{const detail=await api('/'+source+'/'+id+(force?'/refresh':''),force?{}:undefined,{controller});if(current===generation&&sequence===detailSequence){detailCache.set(selected,detail);state.detail=detail;state.reading=false;const latestSummary=state.catalog.items.find(item=>identity(item)===selected);if(latestSummary&&latestSummary.updatedAt===detail.item.updatedAt){latestSummary.bodyFetchedAt=detail.item.bodyFetchedAt;latestSummary.bodyStale=detail.item.bodyUpdatedAt!==detail.item.updatedAt;}repaint();}}
    catch(error){if(current===generation&&sequence===detailSequence&&error.name!=='AbortError'){state.detailError=error.message;state.reading=false;repaint();}}
  }
  function applyFilters(){cancelTask(searchTimer);load(false,{resetList:true});}
  function mount(element) {
    unmount();root=element;events=new AbortController();requests=new AbortController();parts.clear();globalThis.document?.body?.classList.add('civitai-updates-page','civitai-workbench-page');const options={signal:events.signal};repaint();sourcesPanel.mount(root,options);listPanel.mount(root,options);
    root.addEventListener('click',event=>{const target=event.target.closest('[data-cu-action]');if(!target)return;const action=target.dataset.cuAction,value=target.dataset.value;
      if(action==='refresh')refresh();else if(action==='refresh-source')refresh(value);else if(action==='select')read(value);
      else if(action==='retry-catalog'){pollFailures=0;load();}
      else if(action==='refresh-detail'){if(state.selected.startsWith('changelog:')){const selected=state.selected,current=generation;refresh('changelog').then(()=>{if(root&&generation===current&&state.selected===selected)read(selected,false,true);});}else read(state.selected,true);}
      else if(action==='close-detail'){closeDetail();repaint();}
      else if(action==='focus'){state.focused=!state.focused;repaint({preserveReader:true});}
      else if(action==='sources'){state.sourcesOpen=!state.sourcesOpen;repaint();}
      else if(action==='source'){state.source=value;state.type='';state.tag='';applyFilters();}
      else if(action==='tag'){state.tag=value;applyFilters();}
      else if(action==='type'){state.type=value;applyFilters();}
      else if(action==='clear'){state.query='';state.type='';state.tag='';applyFilters();}
    },options);
    root.addEventListener('input',event=>{if(!event.target.matches('.cu-filters input'))return;state.query=event.target.value;invalidateCatalog();cancelTask(searchTimer);searchTimer=scheduleTask(applyFilters,250);},options);
    root.addEventListener('change',event=>{if(!event.target.matches('.cu-filters select'))return;state[event.target.name]=event.target.value;applyFilters();},options);
    root.addEventListener('submit',event=>{if(!event.target.matches('.cu-filters'))return;event.preventDefault();const data=new FormData(event.target);state.query=String(data.get('q')||'');state.type=String(data.get('type')||'');state.tag=String(data.get('tag')||'');applyFilters();},options);
    root.addEventListener('keydown',event=>{if(event.key==='Escape'&&state.selected){closeDetail();repaint();}if(['ArrowDown','ArrowUp'].includes(event.key)&&event.target.matches('.cu-item')){event.preventDefault();const buttons=[...root.querySelectorAll('.cu-item')],index=buttons.indexOf(event.target);buttons[index+(event.key==='ArrowDown'?1:-1)]?.focus();}},options);
    root.addEventListener('error',event=>{if(event.target.tagName==='IMG')event.target.hidden=true;},{...options,capture:true});
    load(true);
  }
  function unmount(){cancelTask(freshnessTimer);generation++;detailSequence++;invalidateCatalog();detailRequest?.abort();cancelTask(searchTimer);events?.abort();requests?.abort();sourcesPanel.dispose();listPanel.dispose();root=null;state.refreshing=false;state.reading=false;parts.clear();globalThis.document?.body?.classList.remove('civitai-updates-page','civitai-workbench-page');}
  function setContentRatings(prefs){
    const next=JSON.stringify([prefs?.configured,prefs?.mask,prefs?.revision]);if(next===ratingKey)return;ratingKey=next;
    generation++;detailSequence++;invalidateCatalog();detailRequest?.abort();requests?.abort();requests=new AbortController();cancelTask(searchTimer);detailCache.clear();state.refreshing=false;state.reading=false;
    const withoutMedia=item=>({...item,previewUrl:null,bodyHtml:item.bodyHtml?.replace(/<img\b[^>]*>/gi,'')});
    state.catalog.items=state.catalog.items.map(withoutMedia);if(state.detail)state.detail={...state.detail,item:withoutMedia(state.detail.item)};repaint();
    if(root){const selected=state.selected,current=generation;load().then(()=>{if(root&&generation===current&&selected&&state.selected===selected)read(selected,false,true);});}
  }
  return {render,mount,unmount,setContentRatings};
}
