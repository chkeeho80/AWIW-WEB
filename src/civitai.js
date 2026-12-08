import {getLocale} from './i18n.js';
import {createModelDownloadFlow,renderModelFileGroups} from './model-download.js';
import {renderCivitaiCreatorActions,createCreatorFeedPicker} from './civitai-creator-actions.js';
import {describeCivitaiFile} from './civitai-file-presentation.js';

export function createCivitai({icon=()=>'',escapeHtml,toast=()=>{},navigate=()=>{},openPrompt=()=>{},openModel=()=>{},openContentRatings=()=>{},chooseFolder}={}) {
  const esc=escapeHtml||((s='')=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])));
  const tr=(en,ko)=>getLocale()==='ko'?ko:en;
  const state={q:'',type:'',creator:'',sort:'Newest',submitted:null,searched:false,detail:false,mediaIndex:0,
    items:[],versions:[],version:null,cursor:null,busy:false,contextLoading:false,contextReady:false,contextError:'',error:'',sources:[],destination:'',downloadFolderPath:'',settings:null,downloadPlan:null,hideDownloadNotice:false,fileId:0,baseModel:'',hideOwned:false,recent:[]};
  let root=null,generation=0,abort=null,pendingSearch=false,creatorFeedPicker=null,searchQuery=null;
  let contentRatings={configured:false,mask:0,revision:0},ratingsReload=false;
  const scroll={results:0,info:0,files:0,detail:0};
  const button=(label,action,value='',extra='')=>{const added=extra.match(/\bclass="([^"]*)"/);return `<button type="button" class="button${added?' '+esc(added[1]):''}" data-c-action="${action}" data-value="${esc(value)}" ${extra.replace(/\bclass="[^"]*"/,'')}>${label}</button>`;};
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
  const ownedFile=file=>Boolean(file?.ownedIds?.length||file?.ownedCopies?.length);
  const ownedVersion=version=>(version?.files||[]).some(ownedFile);
  const fileSize=file=>{const bytes=Number(file?.sizeKB)*1024;if(!Number.isFinite(bytes)||bytes<=0)return '';const unit=bytes>=1024**3?'GB':bytes>=1024**2?'MB':'KB',amount=bytes/(unit==='GB'?1024**3:unit==='MB'?1024**2:1024);return (amount>=100?amount.toFixed(0):amount.toFixed(1).replace(/\.0$/,''))+' '+unit;};
  const versionsOf=item=>item.versions?.length?item.versions:[item];
  function visibleItems(){return state.items.filter(item=>!state.hideOwned||versionsOf(item).some(version=>!ownedVersion(version)));}
  function selectedFile(){const files=state.version?.files||[];return files.find(file=>file.id===state.fileId)||files.find(file=>file.hashes?.SHA256&&!ownedFile(file))||files.find(file=>ownedFile(file))||files[0]||null;}
  function inputKind(){const value=state.q.trim();return /^https?:\/\//i.test(value)?tr('Link','링크'):/^urn:air:/i.test(value)?'AIR':/^model:\d+$/i.test(value)?'Model ID':/^version:\d+$/i.test(value)?'Version ID':/^[a-f0-9]{8,64}$/i.test(value)?tr('Hash','해시'):tr('Name','이름');}
  function rememberSearch(query){
    const value=String(query||'').trim();
    if(!value||value.length>240||/[?&](?:token|key|auth|api_key)=/i.test(value)||/^[a-z]:[\\/]/i.test(value))return;
    state.recent=[value,...state.recent.filter(item=>item!==value)].slice(0,6);
    try{globalThis.localStorage?.setItem('awiw.civitai.search.recent',JSON.stringify(state.recent));}catch{/* Recent searches are optional local convenience. */}
  }
  function versionCard(v){
    const media=v.images?.find(image=>cover(image)),selected=state.version?.modelId===v.modelId&&state.detail;
    return `<button type="button" class="c-result${selected?' selected':''}" data-c-action="version" data-value="${v.id}" data-model-id="${esc(v.modelId||v.id)}" aria-pressed="${selected}" ${disabled()}><span class="c-search-cover">${media?`<img src="${esc(cover(media))}" alt="" loading="lazy" decoding="async">`:`<span class="c-no-preview">${icon('box')}<small>${previewNotice(v.previewStatus)}</small></span>`}<span class="c-search-badges"><span>${esc(v.type)}</span>${v.baseModel?`<span>${esc(v.baseModel)}</span>`:''}</span>${ownedVersion(v)?`<span class="c-search-owned">${tr('In your library','보유 중')}</span>`:''}</span><span class="c-search-card-caption"><strong>${esc(v.modelName||v.name)}</strong><small>${esc(v.creator||'Civitai')}</small><small>${esc(v.name)}</small></span></button>`;
  }
  function mediaView(){
    const images=state.version.images||[],media=images[state.mediaIndex]||images[0];
    const mediaKey=JSON.stringify([state.version.id,state.mediaIndex,state.version.previewStatus,state.version.modelName,images.map(image=>[image.id,image.type,image.posterUrl,image.previewUrl,image.videoUrl,image.url,image.username])]);
    const others=images.map((value,index)=>({value,index})).filter(item=>item.index!==state.mediaIndex).slice(0,2);
    const creatorActions=media?renderCivitaiCreatorActions({username:media.username||'',imageId:media.id,creatorLabel:tr('Sample image creator','예제 이미지 제작자'),actionAttribute:'data-c-action="creator-feed"'}):'';
    return `<section class="c-search-media" aria-label="${tr('Model samples','모델 예제')}" data-media-key="${esc(mediaKey)}"><div class="c-search-mosaic${others.length?'':' single'}"><div class="c-search-hero">${!media?`<span class="c-no-preview">${previewNotice(state.version.previewStatus)}</span>`:media.type==='video'?`<video controls playsinline preload="metadata" ${cover(media)?`poster="${esc(cover(media))}"`:''} src="${esc(media.videoUrl||media.url)}"></video>`:`<button type="button" data-c-action="preview" data-value="${esc(media.previewUrl)}" aria-label="${tr('Enlarge preview','미리보기 확대')}"><img src="${esc(media.previewUrl)}" alt="${esc(state.version.modelName)}"></button>`}${images.length?`<span class="c-search-sample-count">${tr('Sample','예제')} ${state.mediaIndex+1} / ${images.length}</span>`:''}</div>${others.length?`<div class="c-search-media-side">${others.map(({value,index})=>`<button type="button" data-c-action="media" data-value="${index}" aria-label="${tr('Sample','예제')} ${index+1}">${cover(value)?`<img src="${esc(cover(value))}" alt="" loading="lazy">`:icon('image')}${value.type==='video'?`<span class="c-search-video-mark">${icon('video')}</span>`:''}</button>`).join('')}</div>`:''}</div>${images.length>1?`<div class="c-search-media-strip" aria-label="${tr('Model samples','모델 예제')}">${images.map((sample,index)=>`<button type="button" data-c-action="media" data-value="${index}" aria-pressed="${state.mediaIndex===index}" aria-label="${tr('Sample','예제')} ${index+1}${sample.type==='video'?' · '+tr('Video','동영상'):''}">${cover(sample)?`<img src="${esc(cover(sample))}" alt="" loading="lazy">`:icon('image')}${sample.type==='video'?'<span>▶</span>':''}</button>`).join('')}</div>`:''}${creatorActions?`<div class="c-search-sample-creator">${creatorActions}</div>`:''}</section>`;
  }
  function filesView(){
    const version=state.version,selected=selectedFile();
    if(version.metadataOnly===true)return `<section class="c-search-files" data-c-scroll="files"><p class="muted small">${tr('Model details loaded from the Civitai website. Download files have not been verified.','Civitai 웹사이트에서 모델 정보를 불러왔습니다. 다운로드 파일은 확인되지 않았습니다.')}</p></section>`;
    return `<section class="c-search-files" data-c-scroll="files"><div class="c-search-section-title"><h3>${tr('Files','파일')}</h3><small>${tr('SHA256 required to download','다운로드에는 SHA256 필요')}</small>${button(icon('rotate-ccw'),'presence','',`${disabled()} class="c-search-presence" title="${tr('Recheck library','보유 여부 확인')}" aria-label="${tr('Recheck library','보유 여부 확인')}"`)}</div>${renderModelFileGroups(version.files||[],file=>{
      const copies=file.ownedCopies||file.ownedIds?.map(id=>({id})),hash=file.hashes?.SHA256,owned=ownedFile(file),locked=!hash&&!owned,info=describeCivitaiFile(file),detail=[info.title,info.details,hash?'SHA256 '+hash.slice(0,8)+'…'+hash.slice(-6):tr('No verified SHA256','확인용 SHA256 없음')].filter(Boolean).join(' · ');
      return `<article class="c-file${selected?.id===file.id?' is-selected':''}" data-file-state="${owned?'owned':hash?'available':'unverified'}"${locked?` title="${tr('No verified SHA256 was supplied. This file cannot be downloaded yet.','확인용 SHA256이 없어 아직 이 파일을 다운로드할 수 없습니다.')}"`:''}><label class="c-search-file-choice"><input type="radio" name="c-search-file" data-c-file="${file.id}" value="${file.id}" ${selected?.id===file.id?'checked':''} ${state.busy||locked?'disabled':''} aria-label="${esc(file.name)}"><span><strong class="c-file-title" title="${esc(file.name)}">${esc(file.name)}</strong><small class="c-file-details" title="${esc(detail)}">${esc(detail)}</small></span><span class="c-search-file-state">${owned?tr('Owned','보유 중'):hash?'SHA256':tr('Unavailable','받을 수 없음')}</span></label><div class="toolbar">${copies?.length?copies.map((copy,index)=>button((icon('arrow-up-right')||'↗')+(copies.length>1?' '+(index+1):''),'owned',copy.id,`title="${esc(copy.path||tr('Open owned model','보유 모델 열기'))}" aria-label="${esc(copies.length>1?tr('Open copy ','복사본 열기 ')+(index+1):tr('Open owned model','보유 모델 열기'))}"`)).join(''):''}${button(icon('copy')||tr('Copy SHA256','SHA256 복사'),'copy-hash',file.id,`${state.busy||state.contextLoading||!hash?'disabled':''} title="${tr('Copy SHA256','SHA256 복사')}" aria-label="${tr('Copy SHA256','SHA256 복사')}"`)}</div></article>`;
    },esc)||`<p class="muted">${tr('No files are available for this version.','이 버전에서 받을 수 있는 파일이 없습니다.')}</p>`}</section>`;
  }
  function downloadFooter(){
    const version=state.version;if(version.metadataOnly===true)return `<footer class="c-search-download-footer"><small>${tr('Download files have not been verified.','다운로드 파일은 확인되지 않았습니다.')}</small></footer>`;const file=selectedFile(),copies=file?.ownedCopies||file?.ownedIds?.map(id=>({id})),owned=ownedFile(file),canDownload=Boolean(file?.hashes?.SHA256&&state.contextReady&&!version.metadataOnly);
    const label=owned?tr('Open owned model','보유 모델 열기'):version.metadataOnly?tr('Download files unverified','다운로드 파일 미확인'):file?`${version.name||tr('Version','버전')} · ${tr('Download','받기')}${fileSize(file)?' · '+fileSize(file):''}`:tr('No downloadable file','받을 파일 없음');
    return `<footer class="c-search-download-footer">${button(esc(label),owned?'owned':'download',owned?copies?.[0]?.id||'':file?.id||'',`${disabled()} ${!owned&&!canDownload?'disabled':''} class="primary"`)}<small>${owned?tr('This exact file is linked to your library.','이 파일은 라이브러리에 연결되어 있습니다.'):tr('Review the exact file and destination before transfer.','파일과 저장 위치를 확인한 뒤 다운로드합니다.')}</small></footer>`;
  }
  function modelDetail(){
    if(!state.detail||!state.version)return `<aside class="c-search-detail is-empty" aria-label="${tr('Model details','모델 상세')}" data-c-detail-key="empty"><div class="c-search-detail-empty">${icon('box')}<h2>${tr('Select a model','모델을 선택하세요')}</h2><p>${tr('Choose a result to inspect its samples, versions and files.','검색 결과를 고르면 예제, 버전과 파일을 확인할 수 있어요.')}</p></div></aside>`;
    const version=state.version,facts=[[tr('Model ID','모델 ID'),version.modelId],[tr('Version ID','버전 ID'),version.id],[tr('Base model','기반 모델'),version.baseModel],[tr('Published','게시'),version.publishedAt?.slice(0,10)]].filter(item=>item[1]);
    return `<aside class="c-search-detail" aria-label="${tr('Model details','모델 상세')}" data-c-detail-key="${esc(version.id)}"><div class="c-search-detail-scroll" data-c-scroll="detail">${mediaView()}<section class="c-search-info" data-c-scroll="info"><header class="c-search-model-heading"><div><h2>${esc(version.modelName||version.name)}</h2><small>${esc([version.type,version.baseModel].filter(Boolean).join(' · '))}</small></div><a class="button" href="https://civitai.red/models/${version.modelId}?modelVersionId=${version.id}" target="_blank" rel="noopener noreferrer">${tr('Civitai','Civitai에서 열기')}${icon('arrow-up-right')}</a>${button(icon('x'),'back','',`title="${tr('Clear selection','선택 해제')}" aria-label="${tr('Clear selection','선택 해제')}"`)}</header>${renderCivitaiCreatorActions({username:version.creator||'',creatorLabel:tr('Model creator','모델 제작자'),actionAttribute:'data-c-action="creator-feed"'})}<div class="c-search-version-tabs" role="group" aria-label="${tr('Version','버전')}">${state.versions.map(item=>`<button type="button" class="button" data-c-action="version" data-value="${item.id}" aria-pressed="${item.id===version.id}" ${disabled()}>${esc(item.name)}${ownedVersion(item)?`<small>${tr('Owned','보유')}</small>`:''}</button>`).join('')}</div><label class="c-search-version-select"><span>${tr('Version','버전')}</span><select id="c-version" ${disabled()}>${state.versions.map(item=>`<option value="${item.id}"${item.id===version.id?' selected':''}>${esc(item.name)}</option>`).join('')}</select></label>${version.triggerWords?.length?`<section class="c-search-trigger"><div class="panel-title"><h3>${tr('Trigger words','트리거 단어')}</h3>${button(tr('Make a picture with these','이 단어로 이미지 만들기'),'triggers')}</div><div class="c-search-trigger-chips">${version.triggerWords.map((word,index)=>button(esc(word),'copy-trigger',index,`title="${tr('Copy','복사')}"`)).join('')}</div></section>`:''}<dl class="c-facts c-search-summary-facts">${facts.map(([label,value])=>`<div><dt>${label}</dt><dd>${esc(value)}</dd></div>`).join('')}</dl><details class="c-search-description"><summary>${tr('About this version','버전 설명')}</summary><p class="c-description">${esc(version.description||tr('No description provided.','제공된 설명이 없습니다.'))}</p></details><details class="c-search-identifiers"><summary>${tr('Identifiers & availability','식별 정보 및 공개 상태')}</summary><dl class="c-facts">${[['AIR',version.air],[tr('Availability','공개 상태'),version.availability]].filter(item=>item[1]).map(([label,value])=>`<div><dt>${label}</dt><dd>${esc(value)}</dd></div>`).join('')}</dl></details></section>${filesView()}${version.metadataOnly?'':`<section class="c-search-destination">${downloadDestination({disabled:!state.contextReady||state.busy||state.contextLoading})}</section>`}</div>${downloadFooter()}</aside>`;
  }
  function searchForm(){
    const types=[['',tr('All','전체')],['Checkpoint','Checkpoint'],['LORA','LoRA'],['LoCon','LyCORIS'],['TextualInversion','Embedding']];
    const bases=[...new Set([state.baseModel,...state.items.flatMap(versionsOf).map(item=>item.baseModel)].filter(Boolean))].sort();
    return `<form id="c-search-form" class="c-search-form"><div class="c-search-query"><div class="c-search-query-field">${icon('search')}<input id="c-query" aria-label="${tr('Search Civitai','Civitai 검색')}" placeholder="${tr('Model name, hash, AIR, model:ID, version:ID or URL','모델명, 해시, AIR, model:ID, version:ID 또는 URL')}" value="${esc(state.q)}"><span class="c-search-input-kind" data-c-input-kind>${inputKind()}</span></div><button class="button" ${disabled()}>${tr('Search','검색')}</button></div><div class="c-search-query-help"><small>${tr('Paste a link, hash, AIR or model:ID to open an exact model.','링크·해시·AIR·model:ID로 모델을 바로 엽니다.')}</small>${state.recent.length?`<div class="c-search-recent"><span>${tr('Recent','최근')}</span>${state.recent.slice(0,3).map((query,index)=>button(esc(query),'recent',index,`title="${esc(query)}"`)).join('')}</div>`:''}</div><div class="c-search-options"><div class="c-search-type-pills" role="group" aria-label="${tr('Model type','모델 종류')}">${types.map(([value,label])=>`<button type="button" class="button" data-c-action="type-filter" data-value="${value}" aria-pressed="${state.type===value}">${label}</button>`).join('')}</div><input type="hidden" id="c-type" value="${esc(state.type)}"><label class="c-search-compact-field c-search-other-field"><select id="c-type-more" aria-label="${tr('Other model types','그 밖의 모델 종류')}">${['','VAE','Controlnet','Upscaler','Other'].map(value=>`<option value="${value}"${value===state.type?' selected':''}>${value||tr('Other types','그 밖')}</option>`).join('')}</select></label><label class="c-search-compact-field"><span>${tr('Base','기반')}</span><input id="c-base" value="${esc(state.baseModel)}" list="c-base-catalog" placeholder="${tr('Any','모두')}"><datalist id="c-base-catalog">${bases.map(base=>`<option value="${esc(base)}"></option>`).join('')}</datalist></label><label class="c-search-compact-field c-search-creator-field"><span>${tr('Creator','제작자')}</span><input id="c-creator" value="${esc(state.creator)}" placeholder="${tr('Any','모두')}"></label><label class="c-search-compact-field"><span>${tr('Sort','정렬')}</span><select id="c-sort">${[['Newest',tr('Newest','최신순')],['Most Downloaded',tr('Most downloaded','다운로드순')],['Highest Rated',tr('Highest rated','평점순')]].map(([value,label])=>`<option value="${value}"${state.sort===value?' selected':''}>${label}</option>`).join('')}</select></label></div></form>`;
  }
  function resultsView(){
    const items=visibleItems(),signature=JSON.stringify({items:items.map(item=>versionsOf(item).map(version=>[version.id,version.modelId,version.modelName,version.name,version.type,version.baseModel,version.creator,version.previewStatus,ownedVersion(version),(version.images||[]).map(image=>[image.type,cover(image)])])),cursor:state.cursor,searched:state.searched,submitted:state.submitted,hideOwned:state.hideOwned});
    return `<section class="c-search-results-region" data-c-list-signature="${esc(signature)}"><header class="c-search-region-heading"><strong>${state.submitted?.q?`“${esc(state.submitted.q)}” ${tr('results','검색 결과')}`:tr('Results','검색 결과')}</strong><span>${state.searched?`${state.items.length} ${tr('models loaded','개 모델 표시')}`:''}</span><label class="c-search-hide-owned"><input type="checkbox" id="c-hide-owned"${state.hideOwned?' checked':''} ${disabled()}><span>${tr('Hide owned models','보유 모델 숨기기')}</span></label></header><div class="c-search-results-scroll" data-c-scroll="results">${items.length?`<div class="c-search-results-grid">${items.map(item=>versionCard(versionsOf(item).find(version=>!state.hideOwned||!ownedVersion(version)))).join('')}</div>${state.cursor?`<div class="c-search-more">${button(tr('Load more','더 보기'),'more','',disabled())}</div>`:''}`:`<div class="c-empty"><h2>${state.searched?tr('No matching models','검색 결과 없음'):tr('Explore Civitai','Civitai 탐색')}</h2><p>${state.searched?tr('Try another name or adjust the filters.','다른 이름으로 검색하거나 필터를 조정하세요.'):tr('Search by model name or paste an exact model link, hash or AIR. Leave the search empty to browse the catalog.','모델 이름이나 링크·해시·AIR로 검색하세요. 검색어 없이 검색하면 카탈로그를 둘러볼 수 있습니다.')}</p></div>`}</div></section>`;
  }
  function render(){
    const heading=`<header class="studio-heading civitai-studio-heading"><div><h1>${tr('Search','검색')}</h1></div></header>`;
    if(!contentRatings.configured)return `<div class="civitai-workspace civitai-search">${heading}<section class="c-empty panel"><h2>${tr('Choose content ratings to browse Civitai','Civitai를 탐색할 콘텐츠 등급을 선택하세요')}</h2><p>${tr('Your selection applies to Search, Curate, and image collections.','선택한 등급은 검색, 큐레이트, 이미지 컬렉션에 함께 적용됩니다.')}</p>${button(tr('Choose content ratings','콘텐츠 등급 선택'),'content-ratings')}</section></div>`;
    return `<div class="civitai-workspace civitai-search">${heading}<div class="c-search-browser"><main class="c-search-list">${searchForm()}<div class="c-search-status">${status()}</div>${resultsView()}</main>${modelDetail()}</div><dialog id="c-preview-dialog" class="c-dialog" aria-label="${tr('Preview','미리보기')}"><div class="panel-title"><h2>${tr('Preview','미리보기')}</h2>${button(tr('Close','닫기'),'close-preview')}</div><div id="c-preview-body"></div></dialog>${downloadReview()}</div>`;
  }

  function captureScroll(){for(const key of Object.keys(scroll)){const node=root?.querySelector(`[data-c-scroll="${key}"]`);if(node)scroll[key]=node.scrollTop;}}
  function refresh({capture=true}={}){
    if(!root?.isConnected)return;if(capture)captureScroll();root.querySelector('#c-download-dialog')?.close();
    const markup=render(),currentBrowser=root.querySelector('.c-search-browser');
    if(currentBrowser&&root.ownerDocument?.createElement){
      const template=root.ownerDocument.createElement('template');template.innerHTML=markup;
      const nextBrowser=template.content.querySelector('.c-search-browser');
      if(nextBrowser){
        const replace=selector=>{const previous=root.querySelector(selector),next=template.content.querySelector(selector);if(previous&&next)previous.replaceWith(next);};
        const form=root.querySelector('.c-search-form'),nextForm=template.content.querySelector('.c-search-form');
        if(form?.outerHTML!==nextForm?.outerHTML)replace('.c-search-form');
        replace('.c-search-status');
        const list=root.querySelector('.c-search-results-region'),nextList=template.content.querySelector('.c-search-results-region');
        if(list?.dataset.cListSignature!==nextList?.dataset.cListSignature)replace('.c-search-results-region');
        for(const card of root.querySelectorAll('.c-result')){const selected=state.detail&&String(state.version?.modelId||state.version?.id)===card.dataset.modelId;card.classList.toggle('selected',selected);card.setAttribute('aria-pressed',String(selected));card.disabled=state.busy||state.contextLoading;}
        const hideOwned=root.querySelector('#c-hide-owned');if(hideOwned){hideOwned.checked=state.hideOwned;hideOwned.disabled=state.busy||state.contextLoading;}
        const more=root.querySelector('[data-c-action="more"]');if(more)more.disabled=state.busy||state.contextLoading;
        const detail=root.querySelector('.c-search-detail'),nextDetail=template.content.querySelector('.c-search-detail');
        if(detail?.dataset.cDetailKey===nextDetail?.dataset.cDetailKey&&state.detail){
          const media=root.querySelector('.c-search-media'),nextMedia=template.content.querySelector('.c-search-media');
          if(media?.dataset.mediaKey!==nextMedia?.dataset.mediaKey)replace('.c-search-media');
          for(const selector of ['.c-search-info','.c-search-files','.c-search-destination','.c-search-download-footer'])replace(selector);
        }else replace('.c-search-detail');
        root.querySelector('#c-download-dialog')?.remove();const review=template.content.querySelector('#c-download-dialog');if(review)root.querySelector('.civitai-search').append(review);
      }else root.innerHTML=markup;
    }else root.innerHTML=markup;
    bind();
    for(const key of Object.keys(scroll)){const node=root.querySelector(`[data-c-scroll="${key}"]`);if(node)node.scrollTop=scroll[key];}
    const dialog=root.querySelector('#c-download-dialog');if(dialog){dialog.showModal();dialog.oncancel=event=>{event.preventDefault();if(!state.busy){state.downloadPlan=null;state.error='';refresh();}};}
  }
  async function search(more=false,submitted=null){
    if(!contentRatings.configured)return;ratingsReload=false;
    const current=generation,query=submitted||(more?state.submitted:{q:state.q,type:state.type,username:state.creator,sort:state.sort,...(state.baseModel?{base:state.baseModel}:{})});if(!query)return;
    const requestQuery={...query};searchQuery=requestQuery;
    try{
      const result=await api('/api/civitai/search?'+new URLSearchParams({...query,...(more&&state.cursor?{cursor:state.cursor}:{})}));if(current!==generation)return;
      const items=result.versions?[...Map.groupBy(result.versions,v=>v.modelId||v.id)].map(([id,versions])=>({id,versions})):result.items||[];
      // Results, their query, and the next-page cursor only advance together.
      state.items=more?[...new Map([...state.items,...items].map(item=>[item.id,item])).values()]:items;state.submitted={...query};state.searched=true;state.cursor=result.nextCursor||null;rememberSearch(query.q);
      if(!more){scroll.results=0;const node=root?.querySelector('[data-c-scroll="results"]');if(node)node.scrollTop=0;state.versions=result.versions||[];state.version=state.versions[0]||null;state.downloadFolderPath='';state.downloadPlan=null;state.detail=!!state.version;state.mediaIndex=0;state.fileId=state.version?.files?.some(file=>file.id===Number(result.fileId))?Number(result.fileId):0;scroll.info=scroll.files=scroll.detail=0;}
    }finally{if(searchQuery===requestQuery)searchQuery=null;}
  }
  function selectVersion(value){
    const version=state.items.flatMap(m=>m.versions||[]).find(v=>v.id===Number(value))||state.versions.find(v=>v.id===Number(value));if(!version)return;
    captureScroll();const item=state.items.find(m=>m.versions?.some(v=>v.id===version.id));if(item)state.versions=item.versions;
    state.version=version;state.downloadFolderPath='';state.downloadPlan=null;state.detail=true;state.mediaIndex=0;state.fileId=0;scroll.info=scroll.files=scroll.detail=0;refresh({capture:false});
  }
  async function refreshPresence(){
    const id=state.version.id,current=generation,version=await api(`/api/civitai/versions/${id}?cached=1`);if(current!==generation||state.version?.id!==id)return;
    state.version=version;state.versions=state.versions.map(v=>v.id===id?version:v);state.items=state.items.map(m=>({...m,versions:m.versions.map(v=>v.id===id?version:v)}));
  }
  function draft(event){const key={'c-query':'q','c-type':'type','c-type-more':'type','c-creator':'creator','c-sort':'sort','c-base':'baseModel'}[event.target.id];if(key)state[key]=event.target.value;if(event.target.id==='c-query'){const kind=root?.querySelector('[data-c-input-kind]');if(kind)kind.textContent=inputKind();}}
  function bind(){
    root.oninput=draft;
    root.onsubmit=e=>{if(e.target.id!=='c-search-form')return;e.preventDefault();for(const id of ['c-query','c-type','c-creator','c-sort','c-base']){const input=root.querySelector('#'+id);if(input)draft({target:input});}task(()=>search());};
    root.onchange=e=>{draft(e);if(state.busy||state.contextLoading)return;if(e.target.id==='c-version')selectVersion(e.target.value);if(e.target.dataset?.cFile){const file=state.version?.files?.find(item=>item.id===Number(e.target.dataset.cFile));if(file&&(file.hashes?.SHA256||ownedFile(file))){state.fileId=file.id;refresh();}}if(e.target.id==='c-hide-owned'){state.hideOwned=e.target.checked;refresh();}if(e.target.id==='c-type'||e.target.id==='c-type-more')refresh();if(e.target.id==='c-destination'&&state.contextReady){downloadFlow.selectDestination(e.target.value);refresh();}if(e.target.id==='c-hide-download-notice')state.hideDownloadNotice=e.target.checked;};
    root.onclick=e=>{
      const b=e.target.closest('[data-c-action]');if(!b||b.disabled)return;const action=b.dataset.cAction,value=b.dataset.value;
      if(action==='content-ratings'){openContentRatings();return;}if(state.busy||state.contextLoading||!contentRatings.configured)return;
      if(action==='retry-context'){captureScroll();void hydrateContext();return;}
      if(action==='download'&&!state.contextReady)return;
      if(action==='type-filter'){state.type=value;refresh();return;}
      if(action==='recent'){const query=state.recent[Number(value)];if(query){state.q=query;task(()=>search());}return;}
      if(action==='creator-feed'){creatorFeedPicker?.open(b.dataset.creatorUsername,b);return;}
      if(action==='download-settings'){root.querySelector('#c-download-dialog')?.close();state.downloadPlan=null;state.hideDownloadNotice=false;navigate('settings','downloads');return;}
      if(action==='close-download'){state.downloadPlan=null;state.error='';refresh();return;}
      if(action==='close-preview'){root.querySelector('#c-preview-dialog')?.close();return;}
      if(action==='preview'){const dialog=root.querySelector('#c-preview-dialog');dialog.querySelector('#c-preview-body').innerHTML=`<img class="c-full" src="${esc(value)}" alt="">`;dialog.showModal();return;}
      if(action==='back'){state.detail=false;state.error='';refresh();return;}
      if(action==='media'){state.mediaIndex=Number(value);refresh();return;}
      if(action==='version'){selectVersion(value);return;}
      if(action==='triggers'){openPrompt({positive:state.version.triggerWords.join(', '),source:state.version.modelName,sourceReference:{type:'civitai',id:String(state.version.id)}});return;}
      if(action==='owned'){if(state.version.files?.some(f=>f.ownedIds?.includes(value)||f.ownedCopies?.some(copy=>copy.id===value)))openModel(value);return;}
      task(async()=>{
        if(action==='copy-hash'){const hash=state.version.files.find(f=>f.id===Number(value))?.hashes?.SHA256;if(hash){try{await navigator.clipboard.writeText(hash);toast(tr('Copied','복사됨'),{kind:'success'});}catch(error){toast(tr('Could not copy the hash. Select it and copy it manually.','해시를 복사하지 못했습니다. 텍스트를 선택해 직접 복사하세요.'),{kind:'error'});throw error;}}}
        if(action==='copy-trigger'){const word=state.version?.triggerWords?.[Number(value)];if(word){try{await navigator.clipboard.writeText(word);toast(tr('Copied','복사됨'),{kind:'success'});}catch(error){toast(tr('Could not copy. Select the trigger words and copy manually.','복사하지 못했습니다. 트리거 단어를 선택해 직접 복사하세요.'),{kind:'error'});throw error;}}}
        if(action==='presence')await refreshPresence();if(action==='more')await search(true);if(action==='download'&&state.version?.files?.some(file=>file.id===Number(value)&&file.hashes?.SHA256))await requestDownload(Number(value));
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
    creatorFeedPicker?.destroy();creatorFeedPicker=createCreatorFeedPicker({escapeHtml:esc,toast});root=element;abort=new AbortController();globalThis.document?.body?.classList.add('civitai-search-open','civitai-workbench-page');bind();generation++;
    try{const recent=JSON.parse(globalThis.localStorage?.getItem('awiw.civitai.search.recent')||'[]');state.recent=Array.isArray(recent)?recent.filter(value=>typeof value==='string'&&value.length>0&&value.length<=240).slice(0,6):[];}catch{state.recent=[];}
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
  function unmount(){creatorFeedPicker?.destroy();creatorFeedPicker=null;captureScroll();generation++;abort?.abort();searchQuery=null;root?.querySelector('#c-download-dialog')?.close();root=null;globalThis.document?.body?.classList.remove('civitai-search-open','civitai-workbench-page');state.busy=false;state.contextLoading=false;state.downloadFolderPath='';state.downloadPlan=null;state.hideDownloadNotice=false;}
  function openSearch(q){state.q=q;state.type='';state.creator='';state.baseModel='';state.detail=false;pendingSearch=true;navigate('civitai/search');}
  return {render,mount,unmount,openSearch,setContentRatings};
}
