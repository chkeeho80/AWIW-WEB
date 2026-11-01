import {getLocale} from './i18n.js';
import {createModelDownloadFlow,renderModelFileHeader,renderModelFileGroups} from './model-download.js';
import {renderCivitaiCreatorActions,createCreatorFeedPicker} from './civitai-creator-actions.js';
import {createWorkbenchRegionPanel} from './workbench-region-panel.js';

export function createCivitai({icon=()=>'',escapeHtml,toast=()=>{},navigate=()=>{},openPrompt=()=>{},openModel=()=>{},openContentRatings=()=>{},chooseFolder}={}) {
  const esc=escapeHtml||((s='')=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])));
  const tr=(en,ko)=>getLocale()==='ko'?ko:en;
  const state={q:'',type:'',creator:'',sort:'Newest',submitted:null,searched:false,detail:false,mediaIndex:0,
    items:[],versions:[],version:null,cursor:null,busy:false,contextLoading:false,contextReady:false,contextError:'',error:'',sources:[],destination:'',downloadFolderPath:'',settings:null,downloadPlan:null,hideDownloadNotice:false};
  let root=null,generation=0,abort=null,pendingSearch=false,creatorFeedPicker=null,searchQuery=null;
  let contentRatings={configured:false,mask:0,revision:0},ratingsReload=false;
  const scroll={results:0,info:0,files:0,detail:0};
  const region = options => createWorkbenchRegionPanel({...options,prefix:'civitai',storagePrefix:'awiw.civitai-region'});
  const optionsPanel = region({key:'search-options',label:()=>tr('Search options','검색 옵션'),defaultWidth:244,min:200,max:400,maxRatio:.4});
  const infoPanel = region({key:'search-info',label:()=>tr('Model information','모델 정보'),defaultWidth:360,min:240,max:600,maxRatio:.55});
  const filesPanel = region({key:'search-files',label:()=>tr('Files & download','파일 및 다운로드'),defaultWidth:344,min:270,max:540,maxRatio:.42,direction:'right',breakpoint:1101});
  const panels = [optionsPanel,infoPanel,filesPanel];
  const button=(label,action,value='',extra='')=>`<button type="button" class="button" data-c-action="${action}" data-value="${esc(value)}" ${extra}>${label}</button>`;
  const disabled=()=>state.busy||state.contextLoading?'disabled':'';
  async function api(url,method='GET',body){
    const current=generation;
    if (/^\/api\/civitai\/(?:versions\/|resolve(?:[?]|$))/.test(url)) {
      const scoped=new URL(url,'http://localhost');scoped.searchParams.set('scope','civitai');url=scoped.pathname+scoped.search;
    }
    const response=await fetch(url,{method,signal:abort?.signal,headers:body?{'Content-Type':'application/json','X-AWIW-Request':'1'}:{Accept:'application/json'},...(body?{body:JSON.stringify(body)}:{})});
    const data=await response.json();if(current!==generation)throw new DOMException('Content view changed.','AbortError');if(!response.ok)throw new Error(data.error?.message||tr('The request failed.','요청을 처리하지 못했습니다.'));return data;
  }
  const downloadFlow=createModelDownloadFlow({state,api,getGeneration:()=>generation,getSignal:()=>abort?.signal,chooseFolder,toast,escapeHtml:esc});
  const {renderReview:downloadReview,renderDestination:downloadDestination,planDownload,requestDownload,startDownload}=downloadFlow;
  async function task(run){
    if(state.busy||state.contextLoading||!contentRatings.configured)return;const current=generation;state.busy=true;state.error='';refresh();
    try{await run();}catch(e){if(current===generation&&e.name!=='AbortError')state.error=e.message;}
    finally{if(current===generation){state.busy=false;refresh();}}
  }
  function status(){return `${state.contextError?`<div class="notice warning" role="alert"><p>${tr('Download folders and settings could not be loaded. Retry before downloading.','다운로드 폴더와 설정을 불러오지 못했습니다. 다운로드 전에 다시 시도하세요.')} ${esc(state.contextError)}</p>${button(tr('Retry download options','다운로드 설정 다시 불러오기'),'retry-context','',disabled())}</div>`:''}${state.error?`<p class="notice warning" role="alert">${esc(state.error)}</p>`:''}${state.busy||state.contextLoading?`<p class="c-search-progress" role="status">${tr('Working…','처리 중…')}</p>`:''}`;}
  const previewNotice=status=>status==='filtered'?tr('Hidden by content ratings','콘텐츠 등급 설정으로 숨김'):status==='unrated'?tr('Content rating unavailable','콘텐츠 등급 정보 없음'):tr('No preview available','미리보기 없음');
  function cover(media){return media?.type==='video'?(media.posterUrl||media.previewUrl):media?.previewUrl;}
  function versionCard(v){
    const media=v.images?.find(i=>cover(i));return `<button type="button" class="c-result ${state.version?.id===v.id?'selected':''}" data-c-action="version" data-value="${v.id}" ${disabled()}><span class="c-search-cover">${media?`<img src="${esc(cover(media))}" alt="" loading="lazy">`:`<span class="c-no-preview">${icon('box')}<small>${previewNotice(v.previewStatus)}</small></span>`}<span class="c-search-badges"><span>${esc(v.type)}</span>${v.baseModel?`<span>${esc(v.baseModel)}</span>`:''}</span>${v.files?.some(f=>f.ownedIds?.length)?`<span class="c-search-owned">${tr('In your library','보유 중')}</span>`:''}</span><span><strong>${esc(v.modelName||v.name)}</strong><small>${esc(v.name)}</small><small>${esc(v.creator)}</small></span></button>`;
  }
  function mediaView(){
    const images=state.version.images||[],media=images[state.mediaIndex]||images[0];
    const creatorActions=media?renderCivitaiCreatorActions({username:media.username||'',imageId:media.id,creatorLabel:tr('Sample image creator','예제 이미지 제작자'),actionAttribute:'data-c-action="creator-feed"'}):'';
    return `<aside class="c-search-media"><div class="c-search-hero">${!media?`<span class="c-no-preview">${previewNotice(state.version.previewStatus)}</span>`:media.type==='video'?`<video controls playsinline preload="metadata" ${cover(media)?`poster="${esc(cover(media))}"`:''} src="${esc(media.videoUrl||media.url)}"></video>`:`<button type="button" data-c-action="preview" data-value="${esc(media.previewUrl)}" aria-label="${tr('Enlarge preview','미리보기 확대')}"><img src="${esc(media.previewUrl)}" alt="${esc(state.version.modelName)}"></button>`}</div>${images.length?`<div class="c-search-media-strip" aria-label="${tr('Model samples','모델 예제')}">${images.map((m,i)=>`<button type="button" data-c-action="media" data-value="${i}" aria-pressed="${state.mediaIndex===i}" aria-label="${tr('Sample','예제')} ${i+1}${m.type==='video'?' · '+tr('Video','동영상'):''}">${cover(m)?`<img src="${esc(cover(m))}" alt="" loading="lazy">`:'▶'}${m.type==='video'?'<span>▶</span>':''}</button>`).join('')}</div>`:''}${creatorActions ? `<div class="c-search-sample-creator">${creatorActions}</div>` : ''}</aside>`;
  }
  function filesView(){
    const v=state.version;
    if(v.metadataOnly===true)return `<section class="c-search-files" data-c-scroll="files"><p class="muted small">${tr('Model details loaded from the Civitai website. Download files have not been verified.','Civitai 웹사이트에서 모델 정보를 불러왔습니다. 다운로드 파일은 확인되지 않았습니다.')}</p><a class="button" href="https://civitai.red/models/${v.modelId}?modelVersionId=${v.id}" target="_blank" rel="noopener noreferrer">${tr('View on Civitai','Civitai에서 보기')} ↗</a></section>`;
    return `<section class="c-search-files" data-c-scroll="files">${downloadDestination({disabled:!state.contextReady||state.busy||state.contextLoading})}${renderModelFileGroups(v.files||[],f=>{
      const copies=f.ownedCopies||f.ownedIds?.map(id=>({id})),hash=f.hashes?.SHA256;
      return `<article class="c-file" data-file-state="${copies?.length?'owned':hash?'available':'unverified'}">${renderModelFileHeader(f,esc)}${copies?.length?`<span class="c-search-file-state">${tr('In your library','보유 중')}${copies.length>1?` · ${copies.length} ${tr('copies','개')}`:''}</span>`:!hash?`<small class="c-search-file-warning">${tr('No verified SHA256 was supplied. This file cannot be downloaded yet.','확인용 SHA256이 없어 아직 이 파일을 다운로드할 수 없습니다.')}</small>`:''}<div class="toolbar">${copies?.length?copies.map((copy,index)=>button(esc(copies.length>1?(copy.path||tr('Open copy','복사본 열기')+' '+(index+1)):tr('Open owned model','보유 모델 열기')),'owned',copy.id,`title="${esc(copy.path||'')}"`)).join(''):button(tr('Download this file','이 파일 다운로드'),'download',f.id,state.busy||!state.contextReady||!hash?'disabled':'')}${button(tr('Copy SHA256','SHA256 복사'),'copy-hash',f.id,state.busy||state.contextLoading||!hash?'disabled':'')}</div></article>`;
    },esc)||`<p class="muted">${tr('No files are available for this version.','이 버전에서 받을 수 있는 파일이 없습니다.')}</p>`}</section>`;
  }
  function modelDetail(){
    const v=state.version;
    const info = `<section class="c-search-info" data-c-scroll="info"><span class="eyebrow c-search-base-model">${esc(v.baseModel)}</span><h2>${esc(v.name)}</h2>${renderCivitaiCreatorActions({username:v.creator||'',creatorLabel:tr('Model creator','모델 제작자'),actionAttribute:'data-c-action="creator-feed"'})}${v.triggerWords?.length?`<section class="c-search-trigger"><div class="panel-title"><h3>${tr('Trigger words','트리거 단어')}</h3>${button(tr('Use in Prompt','프롬프트에서 사용'),'triggers')}</div><p>${esc(v.triggerWords.join(', '))}</p></section>`:''}<div class="c-search-description"><h3>${tr('About this version','버전 설명')}</h3><p class="c-description">${esc(v.description||tr('No description provided.','제공된 설명이 없습니다.'))}</p></div><details class="c-search-identifiers"><summary>${tr('Identifiers & availability','식별 정보 및 공개 상태')}</summary><dl class="c-facts">${[[tr('Model ID','모델 ID'),v.modelId],[tr('Version ID','버전 ID'),v.id],['AIR',v.air],[tr('Availability','공개 상태'),v.availability]].filter(x=>x[1]).map(([l,value])=>`<div><dt>${l}</dt><dd>${esc(value)}</dd></div>`).join('')}</dl></details></section>`;
    return `<div class="c-search-detail-head">${button('← '+tr('Back to results','검색 결과로'),'back')}<div><strong>${esc(v.modelName||v.name)}</strong><span>${esc(v.type)}</span></div><label><span>${tr('Version','버전')}</span><select id="c-version" ${disabled()}>${state.versions.map(x=>`<option value="${x.id}" ${x.id===v.id?'selected':''}>${esc(x.name)}</option>`).join('')}</select></label></div>${status()}<div class="c-search-detail-layout" data-c-scroll="detail" ${filesPanel.layoutAttributes()}><div class="c-search-preview-layout" ${infoPanel.layoutAttributes()}>${infoPanel.render({id:'c-model-info',content:info})}<section class="c-search-preview-region"><header class="c-search-region-heading"><strong>${tr('Samples','예제')}</strong><span>${v.images?.length||0}</span></header>${mediaView()}</section></div>${filesPanel.render({id:'c-model-files',content:filesView(),actions:button(icon('rotate-ccw')||'↻','presence','',`${disabled()} title="${tr('Recheck library','보유 여부 확인')}" aria-label="${tr('Recheck library','보유 여부 확인')}"`)})}</div>`;
  }
  function resultsView(){
    const options = `<div class="c-search-options"><label class="c-field"><span>${tr('Model type','모델 종류')}</span><select id="c-type" form="c-search-form">${['','Checkpoint','LORA','LoCon','TextualInversion','VAE','Controlnet','Upscaler','Other'].map(x=>`<option ${x===state.type?'selected':''} value="${x}">${x||tr('All types','모든 종류')}</option>`).join('')}</select></label><label class="c-field"><span>${tr('Creator username','제작자 아이디')}</span><input id="c-creator" form="c-search-form" value="${esc(state.creator)}" placeholder="${tr('Any creator','모든 제작자')}"></label><label class="c-field"><span>${tr('Sort','정렬')}</span><select id="c-sort" form="c-search-form">${[['Newest',tr('Newest','최신순')],['Most Downloaded',tr('Most downloaded','다운로드순')],['Highest Rated',tr('Highest rated','평점순')]].map(([v,l])=>`<option value="${v}" ${state.sort===v?'selected':''}>${l}</option>`).join('')}</select></label><p class="c-search-options-help">${tr('Adjust options, then search. Downloads use your configured category folders.','옵션을 설정한 다음 검색하세요. 다운로드에는 설정된 분류별 폴더를 사용합니다.')}</p></div>`;
    return `<form id="c-search-form" class="c-search-form"><div class="c-search-query"><input id="c-query" aria-label="${tr('Search Civitai','Civitai 검색')}" placeholder="${tr('Model name, hash, AIR, model:ID, version:ID or URL','모델명, 해시, AIR, model:ID, version:ID 또는 URL')}" value="${esc(state.q)}"><button class="button primary" ${disabled()}>${tr('Search','검색')}</button></div></form>${status()}<div class="c-search-results-layout" ${optionsPanel.layoutAttributes()}>${optionsPanel.render({id:'c-search-options',content:options})}<section class="c-search-results-region"><header class="c-search-region-heading"><strong>${tr('Results','검색 결과')}</strong><span>${state.searched?`${state.items.length} ${tr('models loaded','개 모델 표시')}`:''}</span>${state.submitted?.q?`<span class="c-search-query-label">${tr('Results for','검색 결과')} “${esc(state.submitted.q)}”</span>`:''}</header><div class="c-search-results-scroll" data-c-scroll="results">${state.items.length?`<div class="c-search-results-grid">${state.items.map(m=>versionCard(m.versions?.[0]||m)).join('')}</div>${state.cursor?`<div class="c-search-more">${button(tr('Load more','더 보기'),'more','',disabled())}</div>`:''}`:`<div class="c-empty"><span class="studio-eyebrow">${tr('Models · styles · ingredients','모델 · 스타일 · 재료')}</span><h2>${state.searched?tr('No matching models','검색 결과 없음'):tr('Explore Civitai','Civitai 탐색')}</h2><p>${state.searched?tr('Try another name or adjust the filters.','다른 이름으로 검색하거나 필터를 조정하세요.'):tr('Search by model name or paste an exact model link, hash or AIR. Leave the search empty to browse the catalog.','모델 이름으로 검색하거나 모델 링크·해시·AIR을 붙여넣으세요. 검색어 없이 검색하면 카탈로그를 둘러볼 수 있습니다.')}</p></div>`}</div></section></div>`;
  }
  function render(){
    const heading=`<header class="studio-heading civitai-studio-heading"><div><span class="studio-kicker">${tr('Civitai / Search','Civitai / 검색')}</span><h1>${tr('Model discovery','모델 탐색')}</h1></div><p>${tr('Find models and styles for your next creation.','다음 작업에 사용할 모델과 스타일을 찾아보세요.')}</p></header>`;
    if(!contentRatings.configured)return `<div class="civitai-workspace civitai-search">${heading}<section class="c-empty panel"><h2>${tr('Choose content ratings to browse Civitai','Civitai를 탐색할 콘텐츠 등급을 선택하세요')}</h2><p>${tr('Your selection applies to Search, Curate, and image collections.','선택한 등급은 검색, 큐레이트, 이미지 컬렉션에 함께 적용됩니다.')}</p>${button(tr('Choose content ratings','콘텐츠 등급 선택'),'content-ratings')}</section></div>`;
    return `<div class="civitai-workspace civitai-search">${heading}${state.detail&&state.version?modelDetail():resultsView()}<dialog id="c-preview-dialog" class="c-dialog" aria-label="${tr('Preview','미리보기')}"><div class="panel-title"><h2>${tr('Preview','미리보기')}</h2>${button(tr('Close','닫기'),'close-preview')}</div><div id="c-preview-body"></div></dialog>${downloadReview()}</div>`;
  }
  function captureScroll(){for(const key of Object.keys(scroll)){const node=root?.querySelector(`[data-c-scroll="${key}"]`);if(node)scroll[key]=node.scrollTop;}}
  function refresh({capture=true}={}){
    if(!root?.isConnected)return;if(capture)captureScroll();root.querySelector('#c-download-dialog')?.close();root.innerHTML=render();bind();panels.forEach(panel=>panel.restore(root));
    for(const key of Object.keys(scroll)){const node=root.querySelector(`[data-c-scroll="${key}"]`);if(node)node.scrollTop=scroll[key];}
    const dialog=root.querySelector('#c-download-dialog');if(dialog){dialog.showModal();dialog.oncancel=event=>{event.preventDefault();if(!state.busy){state.downloadPlan=null;state.error='';refresh();}};}
  }
  async function search(more=false,submitted=null){
    if(!contentRatings.configured)return;ratingsReload=false;
    const current=generation,query=submitted||(more?state.submitted:{q:state.q,type:state.type,username:state.creator,sort:state.sort});if(!query)return;
    const requestQuery={...query};searchQuery=requestQuery;
    try{
      const result=await api('/api/civitai/search?'+new URLSearchParams({...query,...(more&&state.cursor?{cursor:state.cursor}:{})}));if(current!==generation)return;
      const items=result.versions?[...Map.groupBy(result.versions,v=>v.modelId||v.id)].map(([id,versions])=>({id,versions})):result.items||[];
      // Results, their query, and the next-page cursor only advance together.
      state.items=more?[...new Map([...state.items,...items].map(item=>[item.id,item])).values()]:items;state.submitted={...query};state.searched=true;state.cursor=result.nextCursor||null;
      if(!more){scroll.results=0;const node=root?.querySelector('[data-c-scroll="results"]');if(node)node.scrollTop=0;state.versions=result.versions||[];state.version=state.versions[0]||null;state.downloadFolderPath='';state.downloadPlan=null;state.detail=!!state.version;state.mediaIndex=0;scroll.info=scroll.files=scroll.detail=0;}
    }finally{if(searchQuery===requestQuery)searchQuery=null;}
  }
  function selectVersion(value){
    const version=state.items.flatMap(m=>m.versions||[]).find(v=>v.id===Number(value))||state.versions.find(v=>v.id===Number(value));if(!version)return;
    captureScroll();const item=state.items.find(m=>m.versions?.some(v=>v.id===version.id));if(item)state.versions=item.versions;
    state.version=version;state.downloadFolderPath='';state.downloadPlan=null;state.detail=true;state.mediaIndex=0;scroll.info=scroll.files=scroll.detail=0;refresh({capture:false});
  }
  async function refreshPresence(){
    const id=state.version.id,current=generation,version=await api(`/api/civitai/versions/${id}?cached=1`);if(current!==generation||state.version?.id!==id)return;
    state.version=version;state.versions=state.versions.map(v=>v.id===id?version:v);state.items=state.items.map(m=>({...m,versions:m.versions.map(v=>v.id===id?version:v)}));
  }
  function draft(event){const key={'c-query':'q','c-type':'type','c-creator':'creator','c-sort':'sort'}[event.target.id];if(key)state[key]=event.target.value;}
  function bind(){
    root.oninput=draft;
    root.onsubmit=e=>{if(e.target.id!=='c-search-form')return;e.preventDefault();for(const id of ['c-query','c-type','c-creator','c-sort']){const input=root.querySelector('#'+id);if(input)draft({target:input});}task(()=>search());};
    root.onchange=e=>{draft(e);if(state.busy||state.contextLoading)return;if(e.target.id==='c-version')selectVersion(e.target.value);if(e.target.id==='c-destination'&&state.contextReady){downloadFlow.selectDestination(e.target.value);refresh();}if(e.target.id==='c-hide-download-notice')state.hideDownloadNotice=e.target.checked;};
    root.onclick=e=>{
      const b=e.target.closest('[data-c-action]');if(!b||b.disabled)return;const action=b.dataset.cAction,value=b.dataset.value;
      if(action==='content-ratings'){openContentRatings();return;}if(state.busy||state.contextLoading||!contentRatings.configured)return;
      if(action==='retry-context'){captureScroll();void hydrateContext();return;}
      if(action==='download'&&!state.contextReady)return;
      if(action==='creator-feed'){creatorFeedPicker?.open(b.dataset.creatorUsername,b);return;}
      if(action==='download-settings'){root.querySelector('#c-download-dialog')?.close();state.downloadPlan=null;state.hideDownloadNotice=false;navigate('settings','downloads');return;}
      if(action==='close-download'){state.downloadPlan=null;state.error='';refresh();return;}
      if(action==='close-preview'){root.querySelector('#c-preview-dialog')?.close();return;}
      if(action==='preview'){const dialog=root.querySelector('#c-preview-dialog');dialog.querySelector('#c-preview-body').innerHTML=`<img class="c-full" src="${esc(value)}" alt="">`;dialog.showModal();return;}
      if(action==='back'){state.detail=false;state.error='';refresh();return;}
      if(action==='media'){state.mediaIndex=Number(value);refresh();return;}
      if(action==='version'){selectVersion(value);return;}
      if(action==='triggers'){openPrompt({positive:state.version.triggerWords.join(', '),source:state.version.modelName,sourceReference:{type:'civitai',id:String(state.version.id)}});return;}
      if(action==='owned'){if(state.version.files?.some(f=>f.ownedIds?.includes(value)))openModel(value);return;}
      task(async()=>{
        if(action==='copy-hash'){const hash=state.version.files.find(f=>f.id===Number(value))?.hashes?.SHA256;if(hash){try{await navigator.clipboard.writeText(hash);toast(tr('Copied','복사됨'),{kind:'success'});}catch(error){toast(tr('Could not copy the hash. Select it and copy it manually.','해시를 복사하지 못했습니다. 텍스트를 선택해 직접 복사하세요.'),{kind:'error'});throw error;}}}
        if(action==='presence')await refreshPresence();if(action==='more')await search(true);if(action==='download')await requestDownload(Number(value));
        if(action==='browse-download-folder')await downloadFlow.browseDestination();
        if(action==='reset-download-folder')await downloadFlow.resetDestination();
        if(action==='refresh-download'&&state.downloadPlan){const plan=await planDownload(state.downloadPlan.fileId);if(plan)state.downloadPlan=plan;}
        if(action==='start-download'&&state.downloadPlan)await startDownload(state.downloadPlan,{hideNotice:state.hideDownloadNotice});
      });
    };
  }
  async function hydrateContext(){
    const current=generation;state.contextLoading=true;state.contextReady=false;state.contextError='';refresh({capture:false});
    try{
      const [sources,settings]=await Promise.all([api('/api/model-sources'),api('/api/civitai/settings')]);
      if(current!==generation||!root?.isConnected)return;
      state.sources=sources.items;state.settings=settings;state.contextLoading=false;state.contextReady=true;
      if(state.destination&&!state.sources.some(source=>source.id===state.destination))state.destination='';
      refresh({capture:false});
      if(contentRatings.configured&&(pendingSearch||ratingsReload)){
        const submitted=pendingSearch?null:state.submitted;pendingSearch=false;await task(()=>search(false,submitted));
      }
    }catch(error){if(current===generation&&error.name!=='AbortError'){state.contextError=error.message;state.contextLoading=false;refresh();}}
    finally{if(current===generation&&state.contextLoading){state.contextLoading=false;refresh();}}
  }
  function mount(element){
    creatorFeedPicker?.destroy();creatorFeedPicker=createCreatorFeedPicker({escapeHtml:esc,toast});root=element;abort=new AbortController();globalThis.document?.body?.classList.add('civitai-search-open','civitai-workbench-page');bind();panels.forEach(panel=>panel.mount(root));generation++;
    void hydrateContext();
  }
  function setContentRatings(prefs){
    const next={configured:prefs?.configured===true,mask:Number(prefs?.mask)||0,revision:Number(prefs?.revision)||0};
    if(JSON.stringify(next)===JSON.stringify(contentRatings))return Promise.resolve();
    const hadResults=state.searched||state.busy||state.detail||Boolean(state.submitted);
    // Ratings clear all results. Resume a pending submitted query, never an unsent draft.
    if(searchQuery)state.submitted={...searchQuery};searchQuery=null;
    contentRatings=next;generation++;abort?.abort();abort=new AbortController();creatorFeedPicker?.close();
    root?.querySelector('#c-preview-dialog')?.close();root?.querySelector('#c-download-dialog')?.close();
    Object.assign(state,{items:[],versions:[],version:null,cursor:null,detail:false,mediaIndex:0,busy:false,error:'',downloadFolderPath:'',downloadPlan:null,hideDownloadNotice:false});
    Object.assign(scroll,{results:0,info:0,files:0,detail:0});ratingsReload=hadResults||Boolean(root);
    refresh({capture:false});
    // A ratings response can arrive before mount's local-context requests. They
    // were aborted above, so every active revision hydrates fresh local settings
    // before enabling search/download actions.
    if(root)return hydrateContext();
    return Promise.resolve();
  }
  function unmount(){creatorFeedPicker?.destroy();creatorFeedPicker=null;panels.forEach(panel=>panel.dispose());captureScroll();generation++;abort?.abort();searchQuery=null;root?.querySelector('#c-download-dialog')?.close();root=null;globalThis.document?.body?.classList.remove('civitai-search-open','civitai-workbench-page');state.busy=false;state.contextLoading=false;state.downloadFolderPath='';state.downloadPlan=null;state.hideDownloadNotice=false;}
  function openSearch(q){state.q=q;state.type='';state.creator='';state.detail=false;pendingSearch=true;navigate('civitai/search');}
  return {render,mount,unmount,openSearch,setContentRatings};
}
