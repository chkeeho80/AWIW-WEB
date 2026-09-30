import { getLocale } from './i18n.js';
import { isNewUpdate, updateTopics, meaningfulUpdateLabel, UPDATE_NEW_WINDOW } from './civitai-update-labels.js';

const labels={all:['All updates','모든 업데이트'],changelog:['Changelog','변경 기록'],announcement:['Announcements','공지'],justmaier:['JustMaier','JustMaier'],articles:['Official articles','공식 글']};
const tr=(en,ko)=>getLocale()==='ko'?ko:en;
const label=key=>labels[key]?.[getLocale()==='ko'?1:0]||key;
const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function createCivitaiUpdates({escapeHtml=escape,now=Date.now,scheduleTask=setTimeout,cancelTask=clearTimeout}={}) {
  const e=value=>escapeHtml(String(value??''));
  const state={source:'all',query:'',type:'',tag:'',catalog:{items:[],sources:[],counts:{},facets:{tags:[],types:[]}},selected:'',detail:null,error:'',detailError:'',loading:true,refreshing:false,reading:false,focused:false,sourcesOpen:false};
  const detailCache=new Map(),parts=new Map();
  let root,events,requests,generation=0,poll,searchTimer,detailSequence=0,catalogSequence=0,ratingKey='',freshnessTimer;
  const identity=item=>item.source+':'+item.id;
  const date=value=>value?new Date(value).toLocaleDateString(getLocale()==='ko'?'ko-KR':'en-US',{year:'numeric',month:'short',day:'numeric'}):'—';
  const recent=value=>isNewUpdate(value,now());
  const newBadge=item=>recent(item.publishedAt)?`<span class="cu-new" title="${e(tr('Published less than 7 days ago','게시 후 7일 미만인 새 소식'))}">${e(tr('NEW','새 소식'))}</span>`:'';
  const button=(text,action,extra='')=>`<button class="button" type="button" data-cu-action="${action}" ${extra}>${e(text)}</button>`;
  const layoutClass=()=>`cu-layout ${state.selected?'has-selection':''} ${state.focused&&state.selected?'reading-focus':''}`;
  async function api(route='',body) {
    const response=await fetch('/api/civitai/updates'+route,{signal:requests?.signal,...(body?{method:'POST',headers:{'Content-Type':'application/json','X-AWIW-Request':'1'},body:JSON.stringify(body)}:{})});
    const data=await response.json();if(!response.ok)throw new Error(data.error?.message||data.message||response.statusText);return data;
  }
  function headingView() {
    return `<header class="cu-heading"><div><span class="eyebrow">CIVITAI</span><h1>${e(tr('Updates','업데이트'))}</h1><p>${e(tr('Official changes, announcements and articles.','공식 변경 기록과 공지, 새로운 소식을 확인하세요.'))}</p></div><div class="cu-heading-actions">${button(tr('Feed status','피드 상태'),'sources',`aria-expanded="${state.sourcesOpen}"`)}${button(state.refreshing?tr('Refreshing…','새로 고치는 중…'):tr('Refresh all','전체 새로 고침'),'refresh',state.refreshing?'disabled':'')}</div></header>`;
  }
  function statusView() {
    const failed=state.catalog.sources.filter(feed=>feed.error),pending=state.catalog.sources.reduce((n,feed)=>n+(feed.archivePending||0),0);
    const summary=state.loading?tr('Loading saved updates…','저장된 업데이트를 불러오는 중…'):state.refreshing?tr('Checking for updates. Your saved articles remain available.','새 소식을 확인하는 중입니다. 저장된 글은 계속 읽을 수 있습니다.'):failed.length?tr('Some feeds are unavailable. Saved updates remain available.','일부 피드에 연결할 수 없습니다. 저장된 소식은 계속 볼 수 있습니다.'):pending?tr('Saving article bodies in the background…','백그라운드에서 글 본문을 저장하는 중…'):tr('Saved updates are available offline.','저장된 글은 오프라인에서도 읽을 수 있습니다.');
    return `<div class="cu-status ${failed.length?'has-warning':''}" role="status"><span>${e(summary)}</span>${state.catalog.observedAt?`<small>${e(tr('Checked ','확인: ')+date(state.catalog.observedAt))}</small>`:''}</div>${state.error?`<p class="cu-error" role="alert">${e(state.error)}</p>`:''}${state.sourcesOpen?`<div class="cu-feeds">${state.catalog.sources.map(feed=>`<div class="cu-feed ${feed.error?'has-error':''}"><div><strong>${e(label(feed.id))}</strong><span>${e(feed.status==='refreshing'?tr('Refreshing…','새로 고치는 중…'):feed.error?feed.count?tr('Saved copy','저장된 사본'):tr('Unavailable','연결할 수 없음'):feed.observedAt?tr('Saved locally','로컬에 저장됨'):tr('Not loaded','아직 불러오지 않음'))}</span></div><small>${e(feed.count+' '+tr('updates','개 업데이트'))}${feed.id==='articles'&&feed.count?` · ${e(feed.archived+' / '+feed.count+' '+tr('bodies saved','본문 저장됨'))}`:''}</small>${feed.error?`<p>${e(feed.error)}</p>`:''}${feed.archiveErrors?`<p>${e(tr('Some bodies could not be saved. Open an article to retry.','일부 본문을 저장하지 못했습니다. 글을 열면 다시 시도합니다.'))}</p>`:''}${button(tr('Refresh','새로 고침'),'refresh-source',`data-value="${feed.id}" ${state.refreshing?'disabled':''}`)}</div>`).join('')}</div>`:''}`;
  }
  function filtersView() {
    const types=state.catalog.facets.types.filter(meaningfulUpdateLabel),tags=state.catalog.facets.tags.filter(meaningfulUpdateLabel);
    return `<nav class="cu-source-tabs" aria-label="${e(tr('Update sources','업데이트 출처'))}">${['all','changelog','announcement','justmaier'].map(source=>`<button type="button" data-cu-action="source" data-value="${source}" aria-pressed="${state.source===source}">${e(label(source))}${source!=='all'?` <span>${state.catalog.counts[source]||0}</span>`:''}</button>`).join('')}</nav><form class="cu-filters"><input name="q" value="${e(state.query)}" aria-label="${e(tr('Search title and saved body','제목과 저장된 본문 검색'))}" placeholder="${e(tr('Search title, tags and saved body…','제목, 태그와 저장된 본문 검색…'))}" autocomplete="off">${types.length?`<select name="type" aria-label="${e(tr('Update type','업데이트 종류'))}"><option value="">${e(tr('All types','모든 종류'))}</option>${types.map(type=>`<option ${type===state.type?'selected':''}>${e(type)}</option>`).join('')}</select>`:''}${tags.length?`<select name="tag" aria-label="${e(tr('Tag','태그'))}"><option value="">${e(tr('All tags','모든 태그'))}</option>${tags.map(tag=>`<option ${tag===state.tag?'selected':''}>${e(tag)}</option>`).join('')}</select>`:''}<button class="button" type="submit">${e(tr('Search','검색'))}</button>${state.query||state.tag||state.type?button(tr('Clear','초기화'),'clear'):''}</form>`;
  }
  function listView() {
    let group='';
    const rows=state.catalog.items.map(item=>{
      const key=item.sticky?'pinned':date(item.publishedAt),heading=group===key?'':`<h2 class="cu-date-heading">${e(item.sticky?tr('Pinned updates','고정된 소식'):key)}</h2>`;group=key;
      const topics=updateTopics(item).slice(0,3);
      return `${heading}<button type="button" class="cu-item ${recent(item.publishedAt)?'is-new':''} ${state.selected===identity(item)?'selected':''}" data-cu-action="select" data-value="${identity(item)}" aria-pressed="${state.selected===identity(item)}">${item.previewUrl?`<img src="${e(item.previewUrl)}" loading="lazy" alt="">`:''}<span class="cu-item-copy"><span class="cu-item-meta"><span class="cu-source-badge is-${e(item.source)}">${e(label(item.source==='justmaier'?'articles':item.source))}</span>${topics.map(tag=>`<span class="cu-topic">${e(tag)}</span>`).join('')}${newBadge(item)}</span><strong>${e(item.title)}</strong><span class="cu-item-meta">${e(item.author)} · ${e(date(item.publishedAt))}</span></span></button>`;
    }).join('');
    const fresh=state.catalog.items.filter(item=>recent(item.publishedAt)).length;
    return `<div class="cu-list-heading"><div><strong>${e(state.catalog.items.length+' '+tr('updates','개 업데이트'))}</strong>${fresh?`<span class="cu-new-count">${e(tr(fresh+' new · last 7 days','최근 7일 새 소식 '+fresh+'개'))}</span>`:''}</div><span>${e(tr('Newest first · pinned first','최신순 · 고정 글 우선'))}</span></div><div class="cu-list-scroll" data-cu-scroll="list">${rows||`<div class="cu-empty">${e(state.loading?tr('Loading updates…','업데이트를 불러오는 중…'):state.refreshing?tr('Reading Civitai…','Civitai에서 읽어오는 중…'):state.query||state.type||state.tag?tr('No saved updates match these filters.','조건에 맞는 저장된 소식이 없습니다.'):tr('No saved updates yet. Refresh to load this feed.','저장된 소식이 없습니다. 새로 고침으로 피드를 불러오세요.'))}</div>`}</div>`;
  }
  function detailView() {
    if(!state.selected)return '';
    const item=state.detail?.item,current=state.catalog.items.find(i=>identity(i)===state.selected);
    return `<div class="cu-reader-toolbar">${button(tr('Back to updates','목록으로'),'close-detail')}<div>${button(state.focused?tr('Show timeline','타임라인 표시'):tr('Focus reading','읽기에 집중'),'focus',`aria-pressed="${state.focused}"`)}${button(state.reading?tr('Refreshing…','새로 고치는 중…'):tr('Refresh article','본문 새로 고침'),'refresh-detail',state.reading?'disabled':'')}</div></div><div class="cu-reader-scroll" data-cu-scroll="reader" aria-busy="${state.reading}">${state.detailError?`<p class="cu-error" role="alert">${e(state.detailError)}${item?' '+e(tr('Your saved body remains below.','아래의 저장된 본문은 그대로 읽을 수 있습니다.')):''}</p>`:''}${!item?`<h2>${e(current?.title||'')}</h2><p class="cu-note">${e(state.reading?tr('Loading article…','본문을 불러오는 중…'):tr('The body has not been saved yet. Use Refresh article to retry.','본문이 아직 저장되지 않았습니다. 본문 새로 고침으로 다시 시도하세요.'))}</p>`:`<header><div class="cu-item-meta"><span class="cu-source-badge is-${e(item.source)}">${e(label(item.source==='justmaier'?'articles':item.source))}</span>${newBadge(item)} · ${e(date(item.publishedAt))}</div><h2>${e(item.title)}</h2><p class="cu-byline">${e(item.author)}${item.updatedAt!==item.publishedAt?' · '+e(tr('Updated ','수정: ')+date(item.updatedAt)):''}</p><div class="cu-tags">${updateTopics(item).map(tag=>`<button type="button" data-cu-action="${item.tags.includes(tag)?'tag':'type'}" data-value="${e(tag)}">${e(tag)}</button>`).join('')}</div></header>${state.detail.warning?`<p class="cu-error" role="status">${e(state.detail.warning)} ${e(tr('Showing the saved body.','저장한 본문을 표시합니다.'))}</p>`:''}${item.bodyCached&&item.bodyUpdatedAt!==item.updatedAt?`<p class="cu-note">${e(tr('The article has changed. This is the previously saved body.','글이 변경되었습니다. 이전에 저장한 본문을 표시하고 있습니다.'))}</p>`:''}${item.previewUrl?`<img class="cu-cover" src="${e(item.previewUrl)}" alt="">`:''}${item.mediaHidden?`<p class="cu-note">${e(tr('Some article previews are hidden by your content rating preference. Unclassified images require All ratings.','콘텐츠 등급 설정에 따라 일부 미리보기를 숨겼습니다. 등급이 없는 이미지는 모든 등급을 선택하면 볼 수 있습니다.'))}</p>`:''}<div class="cu-prose">${item.bodyHtml||`<p>${e(item.body||tr('This update has no text body.','본문 텍스트가 없는 업데이트입니다.'))}</p>`}</div>${item.bodyTruncated?`<p class="cu-note">${e(tr('This long article has been shortened in the local archive.','긴 본문의 일부만 로컬에 보관했습니다.'))}</p>`:''}<footer><span>${e(item.bodyFetchedAt?tr('Body saved ','본문 저장: ')+date(item.bodyFetchedAt):'')}</span><a href="https://civitai.com${e(item.pagePath)}" target="_blank" rel="noopener noreferrer">${e(tr('Source reference','출처 보기'))}</a></footer>`}</div>`;
  }
  const views=()=>({heading:headingView(),status:statusView(),filters:filtersView(),list:listView(),reader:detailView()});
  function render() {
    const view=views();
    return `<section class="cu-workspace"><div data-cu-part="heading">${view.heading}</div><div data-cu-part="status">${view.status}</div><div data-cu-part="filters">${view.filters}</div><div class="${layoutClass()}"><section class="cu-list" data-cu-part="list" aria-label="${e(tr('Updates timeline','업데이트 타임라인'))}">${view.list}</section><article class="cu-reader" data-cu-part="reader" ${state.selected?'':'hidden'}>${view.reader}</article></div></section>`;
  }
  function repaint({resetList=false,resetReader=false}={}) {
    if(!root?.isConnected)return;
    const active=globalThis.document?.activeElement;
    const field=active&&root.contains?.(active)&&active.matches?.('.cu-filters input')?{value:active.value,start:active.selectionStart,end:active.selectionEnd}:null;
    const view=views(),layout=root.querySelector('.cu-layout');
    if(!layout){root.innerHTML=render();parts.clear();return;}
    layout.className=layoutClass();
    for(const [name,html] of Object.entries(view)) {
      const element=root.querySelector(`[data-cu-part="${name}"]`);if(!element)continue;
      if(name==='reader')element.hidden=!state.selected;
      const scrollName=name==='list'?'list':name==='reader'?'reader':null,scroll=scrollName?element.querySelector(`[data-cu-scroll="${scrollName}"]`):null;
      const position=scroll?.scrollTop||0;
      if(parts.get(name)!==html){
        element.innerHTML=html;
        parts.set(name,html);const next=scrollName?element.querySelector(`[data-cu-scroll="${scrollName}"]`):null;if(next)next.scrollTop=position;
      }
      if((name==='list'&&resetList)||(name==='reader'&&resetReader)){const next=element.querySelector(`[data-cu-scroll="${scrollName}"]`);if(next)next.scrollTop=0;}
    }
    if(field){const replacement=root.querySelector('.cu-filters input');if(replacement&&replacement!==active){replacement.value=field.value;replacement.focus({preventScroll:true});replacement.setSelectionRange(field.start,field.end);}}
  }
  function closeDetail(){detailSequence++;state.selected='';state.detail=null;state.reading=false;state.detailError='';state.focused=false;}
  function scheduleFreshness() {
    cancelTask(freshnessTimer);
    const time=now(),boundaries=state.catalog.items.flatMap(item=>[Date.parse(item.publishedAt),Date.parse(item.publishedAt)+UPDATE_NEW_WINDOW]).filter(value=>Number.isFinite(value)&&value>time);
    if(root&&boundaries.length)freshnessTimer=scheduleTask(()=>{repaint();scheduleFreshness();},Math.min(2147483647,Math.max(1,Math.min(...boundaries)-time)));
  }
  function schedulePoll(){clearTimeout(poll);if(state.catalog.sources.some(s=>s.archivePending||s.status==='refreshing'))poll=setTimeout(()=>load(false),1800);}
  async function load(autoRefresh=false,{resetList=false}={}) {
    const current=generation,sequence=++catalogSequence;
    try {
      const catalog=await api('?'+new URLSearchParams({source:state.source,q:state.query,type:state.type,tag:state.tag}));
      if(current!==generation||sequence!==catalogSequence)return;
      state.catalog=catalog;state.loading=false;state.error='';
      const selected=catalog.items.find(item=>identity(item)===state.selected);
      if(state.selected&&!selected)closeDetail();
      const refreshSelected=selected&&state.detail?.item&&(state.detail.item.updatedAt!==selected.updatedAt||state.detail.item.bodyFetchedAt!==selected.bodyFetchedAt);
      repaint({resetList});schedulePoll();scheduleFreshness();
      if(refreshSelected)read(state.selected,false,true);
      if(autoRefresh&&catalog.sources.some(s=>s.stale)&&!state.refreshing)refresh('all',false);
    }catch(error){if(current!==generation||sequence!==catalogSequence||error.name==='AbortError')return;state.error=error.message;state.loading=false;repaint();}
  }
  async function refresh(source='all',force=true) {
    if(state.refreshing)return;const current=generation;state.refreshing=true;state.error='';repaint();
    try{await api('/refresh',{source,force});if(current===generation)await load();}catch(error){if(current===generation&&error.name!=='AbortError')state.error=error.message;}finally{if(current===generation){state.refreshing=false;repaint();}}
  }
  async function read(selected,force=false,revalidate=false) {
    const current=generation,sequence=++detailSequence,changed=state.selected!==selected,cached=detailCache.get(selected),summary=state.catalog.items.find(item=>identity(item)===selected);
    if(changed){state.detail=cached||null;}
    state.selected=selected;state.detailError='';
    if(!force&&!revalidate&&cached&&summary&&cached.item.updatedAt===summary.updatedAt&&cached.item.bodyFetchedAt===summary.bodyFetchedAt&&!summary.bodyStale){state.detail=cached;state.reading=false;repaint({resetReader:changed});return;}
    state.reading=true;repaint({resetReader:changed});
    const [source,id]=selected.split(':');
    try{const detail=await api('/'+source+'/'+id+(force?'/refresh':''),force?{}:undefined);if(current===generation&&sequence===detailSequence){detailCache.set(selected,detail);state.detail=detail;state.reading=false;if(summary&&summary.updatedAt===detail.item.updatedAt){summary.bodyFetchedAt=detail.item.bodyFetchedAt;summary.bodyStale=detail.item.bodyUpdatedAt!==detail.item.updatedAt;}repaint();}}
    catch(error){if(current===generation&&sequence===detailSequence&&error.name!=='AbortError'){state.detailError=error.message;state.reading=false;repaint();}}
  }
  function applyFilters(){clearTimeout(searchTimer);load(false,{resetList:true});}
  function mount(element) {
    unmount();root=element;events=new AbortController();requests=new AbortController();parts.clear();globalThis.document?.body?.classList.add('civitai-updates-page');const options={signal:events.signal};repaint();
    root.addEventListener('click',event=>{const target=event.target.closest('[data-cu-action]');if(!target)return;const action=target.dataset.cuAction,value=target.dataset.value;
      if(action==='refresh')refresh();else if(action==='refresh-source')refresh(value);else if(action==='select')read(value);
      else if(action==='refresh-detail'){if(state.selected.startsWith('changelog:')){const selected=state.selected;refresh('changelog').then(()=>{if(root&&state.selected===selected)read(selected,false,true);});}else read(state.selected,true);}
      else if(action==='close-detail'){closeDetail();repaint();}
      else if(action==='focus'){state.focused=!state.focused;repaint();}
      else if(action==='sources'){state.sourcesOpen=!state.sourcesOpen;repaint();}
      else if(action==='source'){state.source=value;state.type='';state.tag='';applyFilters();}
      else if(action==='tag'){state.tag=value;applyFilters();}
      else if(action==='type'){state.type=value;applyFilters();}
      else if(action==='clear'){state.query='';state.type='';state.tag='';applyFilters();}
    },options);
    root.addEventListener('input',event=>{if(!event.target.matches('.cu-filters input'))return;state.query=event.target.value;clearTimeout(searchTimer);searchTimer=setTimeout(applyFilters,250);},options);
    root.addEventListener('change',event=>{if(!event.target.matches('.cu-filters select'))return;state[event.target.name]=event.target.value;applyFilters();},options);
    root.addEventListener('submit',event=>{if(!event.target.matches('.cu-filters'))return;event.preventDefault();const data=new FormData(event.target);state.query=String(data.get('q')||'');state.type=String(data.get('type')||'');state.tag=String(data.get('tag')||'');applyFilters();},options);
    root.addEventListener('keydown',event=>{if(event.key==='Escape'&&state.selected){closeDetail();repaint();}if(['ArrowDown','ArrowUp'].includes(event.key)&&event.target.matches('.cu-item')){event.preventDefault();const buttons=[...root.querySelectorAll('.cu-item')],index=buttons.indexOf(event.target);buttons[index+(event.key==='ArrowDown'?1:-1)]?.focus();}},options);
    root.addEventListener('error',event=>{if(event.target.tagName==='IMG')event.target.hidden=true;},{...options,capture:true});
    load(true);
  }
  function unmount(){cancelTask(freshnessTimer);generation++;detailSequence++;clearTimeout(poll);clearTimeout(searchTimer);events?.abort();requests?.abort();root=null;state.refreshing=false;state.reading=false;parts.clear();globalThis.document?.body?.classList.remove('civitai-updates-page');}
  function setContentRatings(prefs){
    const next=JSON.stringify([prefs?.configured,prefs?.mask,prefs?.revision]);if(next===ratingKey)return;ratingKey=next;
    generation++;detailSequence++;catalogSequence++;requests?.abort();requests=new AbortController();clearTimeout(poll);clearTimeout(searchTimer);detailCache.clear();state.refreshing=false;state.reading=false;
    const withoutMedia=item=>({...item,previewUrl:null,bodyHtml:item.bodyHtml?.replace(/<img\b[^>]*>/gi,'')});
    state.catalog.items=state.catalog.items.map(withoutMedia);if(state.detail)state.detail={...state.detail,item:withoutMedia(state.detail.item)};repaint();
    if(root){const selected=state.selected;load().then(()=>{if(root&&selected&&state.selected===selected)read(selected,false,true);});}
  }
  return {render,mount,unmount,setContentRatings};
}
