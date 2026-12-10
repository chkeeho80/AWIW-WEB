import { UPDATE_NEW_WINDOW } from './civitai-update-labels.js';
import { createCivitaiUpdatesViews } from './civitai-updates-view.js';
import { logicalRect } from './ui-geometry.js';
import { getLocale } from './i18n.js';

const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function createCivitaiUpdates({escapeHtml=escape,now=Date.now,scheduleTask=setTimeout,cancelTask=clearTimeout,openContentRatings=()=>{}}={}) {
  const state={source:'all',query:'',type:'',tag:'',scope:'all',catalog:{items:[],sources:[],counts:{},facets:{tags:[],types:[]}},selected:'',detail:null,error:'',detailError:'',loading:true,refreshing:false,reading:false,topicsOpen:false,ratings:null};
  const detailCache=new Map(),parts=new Map();
  let root,events,requests,catalogRequest,detailRequest,generation=0,poll,searchTimer,detailSequence=0,catalogSequence=0,pollFailures=0,ratingKey='',freshnessTimer,articleHeadings=[],visitedBefore=null;
  const identity=item=>item.source+':'+item.id;
  async function api(route='',body,{controller=new AbortController()}={}) {
    const parent=requests?.signal,abort=()=>controller.abort(parent.reason);
    if(parent?.aborted)abort();else parent?.addEventListener('abort',abort,{once:true});
    try {
      const response=await fetch('/api/civitai/updates'+route,{signal:controller.signal,...(body?{method:'POST',headers:{'Content-Type':'application/json','X-AWIW-Request':'1'},body:JSON.stringify(body)}:{})});
      const data=await response.json();if(!response.ok)throw new Error(data.error?.message||data.message||response.statusText);return data;
    } finally {parent?.removeEventListener('abort',abort);}
  }
  // "New" means posted since the last visit on an earlier day (the last 7 days on a first visit).
  const {render,views,visibleItems,ratingsText}=createCivitaiUpdatesViews({state,escapeHtml,now,since:()=>visitedBefore||0});
  function updateOutlineActive(){
    const reader=root?.querySelector('[data-cu-scroll="reader"]');if(!reader||!articleHeadings.length)return;
    const top=logicalRect(reader).top+48;let selected=0;
    for(const [index,heading] of articleHeadings.entries())if(logicalRect(heading).top<=top)selected=index;
    for(const button of root.querySelectorAll('[data-cu-action="section"]')){const active=Number(button.dataset.value)===selected;button.classList.toggle('is-active',active);if(active)button.setAttribute('aria-current','location');else button.removeAttribute('aria-current');}
  }
  function syncOutline(){
    if(!root?.ownerDocument?.createElement)return;
    const outline=root.querySelector('.cu-reader-outline'),target=outline?.querySelector('[data-cu-toc]');
    articleHeadings=[...(root.querySelectorAll?.('.cu-prose :is(h1,h2,h3,h4)')||[])].filter(heading=>heading.textContent.trim()).slice(0,64);
    if(!outline||!target)return;outline.hidden=!articleHeadings.length;
    const signature=JSON.stringify(articleHeadings.map(heading=>[heading.tagName,heading.textContent.trim()]));
    if(target.dataset.signature!==signature){
      const children=articleHeadings.map((heading,index)=>{const button=root.ownerDocument.createElement('button');button.type='button';button.dataset.cuAction='section';button.dataset.value=String(index);button.dataset.level=heading.tagName.slice(1);button.textContent=heading.textContent.trim();return button;});
      target.replaceChildren(...children);target.dataset.signature=signature;
    }
    updateOutlineActive();
  }
  function scrollSection(value){
    const heading=articleHeadings[Number(value)],reader=root?.querySelector('[data-cu-scroll="reader"]');if(!heading||!reader)return;
    const top=Math.max(0,reader.scrollTop+logicalRect(heading).top-logicalRect(reader).top-16);
    if(reader.scrollTo)reader.scrollTo({top,behavior:'smooth'});else reader.scrollTop=top;
  }
  function repaint({resetList=false,resetReader=false}={}) {
    if(!root?.isConnected)return;
    let host=root.querySelector('.un');
    if(!host){root.innerHTML=render();parts.clear();host=root.querySelector('.un');for(const [name,html] of Object.entries(views()))parts.set(name,html);}
    else for(const [name,html] of Object.entries(views())) {
      const element=root.querySelector(`[data-un="${name}"]`);if(!element||parts.get(name)===html)continue;
      const position=name==='reader'?element.querySelector('[data-cu-scroll="reader"]')?.scrollTop||0:0;
      element.innerHTML=html;parts.set(name,html);
      if(name==='reader'&&position){const next=element.querySelector('[data-cu-scroll="reader"]');if(next)next.scrollTop=position;}
    }
    host.dataset.read=String(Boolean(state.selected));
    const reader=root.querySelector('[data-un="reader"]'),topics=root.querySelector('[data-un="topics"]');
    if(reader)reader.hidden=!state.selected;if(topics)topics.hidden=!state.topicsOpen;
    const ratings=root.querySelector('.un-ratings');if(ratings&&ratings.textContent!==ratingsText())ratings.textContent=ratingsText();
    const field=root.querySelector('.un-field');if(field&&field.value!==state.query&&globalThis.document?.activeElement!==field)field.value=state.query;
    if(resetList){const page=root.querySelector('[data-cu-scroll="list"]');if(page)page.scrollTop=0;}
    if(resetReader){const scroll=root.querySelector('[data-cu-scroll="reader"]');if(scroll)scroll.scrollTop=0;}
    syncOutline();
  }
  function closeDetail(){detailSequence++;detailRequest?.abort();state.selected='';state.detail=null;state.reading=false;state.detailError='';}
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
    try{const detail=await api('/'+source+'/'+id+(force?'/refresh':''),force?{}:undefined,{controller});if(current===generation&&sequence===detailSequence){detailCache.set(selected,detail);state.detail=detail;state.reading=false;const latestSummary=state.catalog.items.find(item=>identity(item)===selected);if(latestSummary&&latestSummary.updatedAt===detail.item.updatedAt){latestSummary.bodyFetchedAt=detail.item.bodyFetchedAt;latestSummary.bodyStale=detail.item.bodyUpdatedAt!==detail.item.updatedAt;if(!latestSummary.bodyExcerpt&&typeof detail.item.body==='string')latestSummary.bodyExcerpt=detail.item.body.replace(/\s+/g,' ').trim().slice(0,280);}repaint();}}
    catch(error){if(current===generation&&sequence===detailSequence&&error.name!=='AbortError'){state.detailError=error.message;state.reading=false;repaint();}}
  }
  function applyFilters(){cancelTask(searchTimer);load(false,{resetList:true});}
  function mount(element) {
    unmount();root=element;events=new AbortController();requests=new AbortController();parts.clear();globalThis.document?.body?.classList.add('civitai-updates-page','civitai-workbench-page');const options={signal:events.signal};
    if(visitedBefore===null){
      // Every visit on the same day shares one mark (the last visit on an earlier day), so reopening the app does not make today's news old.
      visitedBefore=0;
      try{
        const key='awiw.civitai.updates.visit',stored=JSON.parse(globalThis.localStorage?.getItem(key)||'null'),time=now(),day=new Date(time).toDateString();
        const last=Number(stored?.last),kept=Number(stored?.since);
        if(stored?.day===day)visitedBefore=Number.isFinite(kept)&&kept>0&&kept<=time?kept:0;
        else visitedBefore=Number.isFinite(last)&&last>0&&last<=time?last:0;
        globalThis.localStorage?.setItem(key,JSON.stringify({day,since:visitedBefore,last:time}));
      }catch{/* Without storage every visit shows the last 7 days as new. */}
    }
    root.innerHTML='';repaint();
    root.addEventListener('click',event=>{const target=event.target.closest('[data-cu-action]');if(!target||target.disabled)return;const action=target.dataset.cuAction,value=target.dataset.value;
      if(action==='content-ratings')openContentRatings();
      else if(action==='refresh')refresh();else if(action==='refresh-source')refresh(value);else if(action==='select')read(value);
      else if(action==='retry-catalog'){pollFailures=0;load();}
      else if(action==='refresh-detail'){if(state.selected.startsWith('changelog:')){const selected=state.selected,current=generation;refresh('changelog').then(()=>{if(root&&generation===current&&state.selected===selected)read(selected,false,true);});}else read(state.selected,true);}
      else if(action==='close-detail'){closeDetail();repaint();}
      else if(action==='section')scrollSection(value);
      else if(action==='topics'){state.topicsOpen=!state.topicsOpen;repaint();}
      else if(action==='source'){state.source=value;state.type='';state.tag='';state.topicsOpen=false;applyFilters();}
      else if(action==='tag'){state.tag=value;state.topicsOpen=false;closeDetail();applyFilters();}
      else if(action==='type'){state.type=value;closeDetail();applyFilters();}
      else if(action==='clear'){state.query='';state.type='';state.tag='';state.source='all';state.topicsOpen=false;applyFilters();}
    },options);
    root.addEventListener('scroll',event=>{if(event.target.matches?.('[data-cu-scroll="reader"]'))updateOutlineActive();},{...options,capture:true});
    root.addEventListener('input',event=>{if(!event.target.matches('.un-field'))return;state.query=event.target.value;invalidateCatalog();cancelTask(searchTimer);searchTimer=scheduleTask(applyFilters,250);},options);
    root.addEventListener('submit',event=>{if(!event.target.matches('.un-find'))return;event.preventDefault();state.query=String(new FormData(event.target).get('q')||'');applyFilters();},options);
    root.ownerDocument?.addEventListener?.('keydown',event=>{
      if(event.key!=='Escape'||event.defaultPrevented||!root?.isConnected||root.ownerDocument.querySelector('dialog[open]'))return;
      if(state.selected){event.preventDefault();closeDetail();repaint();}else if(state.topicsOpen){event.preventDefault();state.topicsOpen=false;repaint();}
    },options);
    root.addEventListener('error',event=>{if(event.target.tagName==='IMG')(event.target.closest('.un-pic')||event.target).hidden=true;},{...options,capture:true});
    load(true);
  }
  function unmount(){articleHeadings=[];cancelTask(freshnessTimer);generation++;detailSequence++;invalidateCatalog();detailRequest?.abort();cancelTask(searchTimer);events?.abort();requests?.abort();root=null;state.refreshing=false;state.reading=false;parts.clear();globalThis.document?.body?.classList.remove('civitai-updates-page','civitai-workbench-page');}
  function setContentRatings(prefs){
    const next=JSON.stringify([prefs?.configured,prefs?.mask,prefs?.revision]);state.ratings=prefs?{configured:prefs.configured===true,levels:Array.isArray(prefs.levels)?[...prefs.levels]:[]}:null;if(next===ratingKey)return;ratingKey=next;
    generation++;detailSequence++;invalidateCatalog();detailRequest?.abort();requests?.abort();requests=new AbortController();cancelTask(searchTimer);detailCache.clear();state.refreshing=false;state.reading=false;
    const withoutMedia=item=>({...item,previewUrl:null,bodyHtml:item.bodyHtml?.replace(/<img\b[^>]*>/gi,'')});
    state.catalog.items=state.catalog.items.map(withoutMedia);if(state.detail)state.detail={...state.detail,item:withoutMedia(state.detail.item)};repaint();
    if(root){const selected=state.selected,current=generation;load().then(()=>{if(root&&generation===current&&selected&&state.selected===selected)read(selected,false,true);});}
  }
  return {render,mount,unmount,setContentRatings};
}
