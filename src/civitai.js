import {getLocale} from './i18n.js';
import {createModelDownloadFlow,renderModelFileGroups} from './model-download.js';
import {renderCivitaiCreatorActions,createCreatorFeedPicker} from './civitai-creator-actions.js';
import {describeCivitaiFile} from './civitai-file-presentation.js';
import {contentRatingSummary} from './civitai-content-ratings.js';
import {pageZoom,logicalRect} from './ui-geometry.js';

export function createCivitai({icon=()=>'',escapeHtml,toast=()=>{},navigate=()=>{},openPrompt=()=>{},openModel=()=>{},openContentRatings=()=>{},chooseFolder}={}) {
  const esc=escapeHtml||((s='')=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])));
  const tr=(en,ko)=>getLocale()==='ko'?ko:en;
  const state={q:'',type:'',creator:'',sort:'',submitted:null,searched:false,detail:false,mediaIndex:0,
    items:[],versions:[],version:null,cursor:null,busy:false,contextLoading:false,contextReady:false,contextError:'',error:'',sources:[],destination:'',downloadFolderPath:'',settings:null,downloadPlan:null,hideDownloadNotice:false,fileId:0,baseModel:'',hideOwned:false,recent:[],started:false,descOpen:false,baseCatalog:[],baseOpen:false};
  let root=null,generation=0,abort=null,pendingSearch=false,creatorFeedPicker=null,searchQuery=null,queued=false,typeTimer=0,hoverTimer=0,hoverTile=null,bigTimer=0,sizeWatch=null;
  let contentRatings={configured:false,mask:0,revision:0,levels:[]},ratingsReload=false;
  const scroll={results:0,info:0,files:0,detail:0};
  const tileHtml=new WeakMap();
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
    finally{if(current===generation){state.busy=false;refresh();if(queued){queued=false;if(state.started)task(()=>search());}else maybeMore();}}
  }
  // No chosen order means best match for typed words (an exact name comes first) and newest uploads when browsing.
  const sortNow=()=>state.sort||(state.q.trim()?'':'Newest');
  const wanted=()=>({q:state.q,type:state.type,username:state.creator,sort:sortNow(),...(state.baseModel?{base:state.baseModel}:{})});
  const same=target=>Boolean(target)&&JSON.stringify(target)===JSON.stringify(wanted());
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
  // ── View: one lit search line; a wall of results rises under it; a model opens where it stands. ──
  const TYPES=()=>[['',tr('All','전체')],['Checkpoint','Checkpoint'],['LORA','LoRA'],['LoCon','LyCORIS'],['TextualInversion','Embedding'],['VAE','VAE'],['Controlnet','ControlNet'],['Upscaler','Upscaler'],['Other',tr('Other','그 밖에')]];
  const SORTS=()=>[...(state.q.trim()?[['',tr('Best match','관련순')]]:[]),['Newest',tr('Newest','최신순')],['Most Downloaded',tr('Most downloaded','많이 받은 순')],['Highest Rated',tr('Highest rated','평점순')]];
  const tool=(label,action,value='',extra='')=>`<button type="button" class="sv-tool" data-c-action="${action}" data-value="${esc(value)}" ${extra}>${label}</button>`;
  const exactKind=()=>inputKind()!==tr('Name','이름');
  const findVersion=value=>state.items.flatMap(versionsOf).find(v=>v.id===Number(value))||state.versions.find(v=>v.id===Number(value));
  const ratioOf=media=>{const r=Number(media?.width)/Number(media?.height);return Number.isFinite(r)&&r>0?Math.min(1.8,Math.max(.56,r)):.72;};
  function typesView(){return TYPES().map(([value,label])=>`<button type="button" class="sv-word" data-c-action="type-filter" data-value="${value}" aria-pressed="${state.type===value}">${label}</button>`).join('');}
  function sortsView(){return SORTS().map(([value,label])=>`<button type="button" class="sv-word" data-c-action="sort" data-value="${value}" aria-pressed="${sortNow()===value}">${label}</button>`).join('')+`<button type="button" class="sv-word" data-c-action="hide-owned" aria-pressed="${state.hideOwned}">${tr('Hide models I have','가진 모델 숨기기')}</button>`;}
  function helpView(){
    const first=state.q.trim()&&exactKind()?`<span class="sv-seen">${tr('This looks like a model address, hash or ID.','모델 주소·해시·번호로 보입니다.')}</span> ${tr('Press Enter and that model opens right away.','Enter를 누르면 그 모델이 바로 열립니다.')}`:tr('Search by <b>name</b>, or paste a model <b>address · hash · AIR · ID</b> and that model opens right away.','<b>이름</b>으로 찾거나, 모델 <b>주소 · 해시 · AIR · 번호</b>를 붙여 넣으면 그 모델이 바로 열립니다.');
    const recent=state.recent.length?`<span class="sv-recent">${tr('Searched before','전에 찾은 것')}${state.recent.slice(0,4).map((query,index)=>tool(esc(query),'recent',index,`title="${esc(query)}"`)).join('')}</span>`:'';
    return `<span>${first}</span><span>${tr('Leave it empty and press <b>Enter</b> to look around newly uploaded models.','비운 채 <b>Enter</b>를 누르면 새로 올라온 모델을 둘러봅니다.')}</span>${recent}`;
  }
  function stateView(){
    if(state.contextError)return `<span class="sv-warn" role="alert">${tr('Download folders and settings could not be loaded.','다운로드 폴더와 설정을 불러오지 못했습니다.')} ${esc(state.contextError)}</span>${tool(tr('Try again','다시 시도'),'retry-context','',disabled())}`;
    if(state.error&&!state.downloadPlan)return `<span class="sv-warn" role="alert">${esc(state.error)}</span>`;
    if(state.busy||state.contextLoading||queued)return `<span>${state.searched&&!queued?tr('Working…','처리 중…'):tr('Searching…','찾는 중…')}</span>`;
    if(!state.searched)return '';
    const count=visibleItems().length,hidden=state.items.length-count;
    return `<span>${state.submitted?.q?tr(`${count} models found`,`찾은 모델 ${count}개`):tr(`${count} newly uploaded models`,`새로 올라온 모델 ${count}개`)}${hidden?` · ${tr(`${hidden} hidden because you have them`,`가진 모델 ${hidden}개 숨김`)}`:''}${state.cursor?` · ${tr('more as you scroll','내리면 더 나옵니다')}`:''}</span>`;
  }
  // A model page can hold versions for several base models: the tile names them all (up to two, then "+n").
  const bare=value=>String(value||'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,'');
  function baseList(versions){const bases=[...new Set(versions.map(item=>item.baseModel).filter(Boolean))];return bases.length>2?bases.slice(0,2).join(' · ')+' '+tr(`+${bases.length-2} more`,`외 ${bases.length-2}개`):bases.join(' · ');}
  function tile(v,versions=[v]){
    const media=v.images?.find(image=>cover(image)),owned=ownedVersion(v);
    return `<button type="button" class="sv-tile" data-c-action="open" data-value="${v.id}" data-model-id="${esc(v.modelId||v.id)}" data-r="${ratioOf(media)}"><span class="sv-ph">${media?`<img class="on" src="${esc(cover(media))}" alt="" loading="lazy" decoding="async"><img alt="" decoding="async">`:`<span class="sv-nopic">${previewNotice(v.previewStatus)}</span>`}</span><strong>${esc(v.modelName||v.name)}</strong><small>${esc([v.creator||'Civitai',v.type,baseList(versions)||v.baseModel].filter(Boolean).join(' · '))}${owned?` · <b>${tr('In your library','가지고 있음')}</b>`:''}</small></button>`;
  }
  function wallView(){
    const items=visibleItems();
    if(!items.length)return state.searched&&!state.busy?`<p class="sv-none"><strong>${tr('Nothing matched.','맞는 모델이 없습니다.')}</strong>${tr('Try another name, or loosen the words above.','다른 이름으로 찾거나 위의 조건을 풀어 보세요.')}</p>`:'';
    return items.map(item=>tile(versionsOf(item).find(version=>!state.hideOwned||!ownedVersion(version))||versionsOf(item)[0],versionsOf(item))).join('');
  }
  function bigView(){
    const images=state.version?.images||[],media=images[state.mediaIndex]||images[0];
    if(!media||!(cover(media)||media.videoUrl||media.url))return `<span class="sv-nopic">${previewNotice(state.version?.previewStatus)}</span>`;
    if(media.type==='video')return `<video controls playsinline loop preload="metadata" ${cover(media)?`poster="${esc(cover(media))}"`:''} src="${esc(media.videoUrl||media.url)}"></video>`;
    return `<button type="button" data-c-action="preview" data-value="${esc(media.url||media.previewUrl)}" aria-label="${tr('See it larger','크게 보기')}"><img src="${esc(media.previewUrl)}" alt="${esc(state.version.modelName||'')}"></button>`;
  }
  function filesView(){
    const version=state.version,selected=selectedFile();
    if(version.metadataOnly===true)return `<p class="sv-note">${tr('These details came from the Civitai website. Its files have not been verified, so they cannot be downloaded here.','Civitai 웹사이트에서 불러온 정보입니다. 파일이 확인되지 않아 여기서는 받을 수 없습니다.')}</p>`;
    return (renderModelFileGroups(version.files||[],file=>{
      const copies=file.ownedCopies||file.ownedIds?.map(id=>({id})),hash=file.hashes?.SHA256,owned=ownedFile(file),locked=!hash&&!owned,info=describeCivitaiFile(file),detail=[info.title,info.details,owned?tr('in your library','라이브러리에 있음'):hash?tr('verified by SHA256','SHA256 확인됨'):tr('no verified SHA256 — cannot be downloaded','확인용 SHA256 없음 — 받을 수 없음')].filter(Boolean).join(' · ');
      return `<div class="sv-file${selected?.id===file.id?' is-on':''}${locked?' is-locked':''}"><label><input type="radio" name="c-search-file" data-c-file="${file.id}" value="${file.id}" ${selected?.id===file.id?'checked':''} ${state.busy||locked?'disabled':''}><span><strong title="${esc(file.name)}">${esc(file.name)}</strong><small>${esc(detail)}</small></span></label><span class="sv-file-tools">${copies?.length?copies.map((copy,index)=>tool(tr('Open mine','내 것 열기')+(copies.length>1?' '+(index+1):'')+' ↗','owned',copy.id,`title="${esc(copy.path||'')}"`)).join(''):''}${hash?tool(tr('Copy SHA256','SHA256 복사'),'copy-hash',file.id,disabled()):''}</span></div>`;
    },esc)||`<p class="sv-note">${tr('This version has no files to download.','이 버전에는 받을 파일이 없습니다.')}</p>`)+`<p class="sv-note">${tool(tr('Check my library again','내 라이브러리 다시 확인'),'presence','',disabled())}</p>`;
  }
  function goView(){
    const version=state.version,file=selectedFile(),copies=file?.ownedCopies||file?.ownedIds?.map(id=>({id})),owned=ownedFile(file),meta=version.metadataOnly===true,canDownload=Boolean(file?.hashes?.SHA256&&state.contextReady&&!meta);
    const label=owned?tr('Open it in my library','내 라이브러리에서 열기'):meta||!file?tr('No file to download','받을 파일 없음'):!file.hashes?.SHA256?tr('Cannot be downloaded yet','아직 받을 수 없음'):`${tr('Download','받기')}${fileSize(file)?' · '+fileSize(file):''}`;
    return `<button type="button" class="sv-pill" data-c-action="${owned?'owned':'download'}" data-value="${esc(owned?copies?.[0]?.id||'':file?.id||'')}" ${disabled()} ${!owned&&!canDownload?'disabled':''}>${esc(label)}</button><a class="sv-tool" href="https://civitai.red/models/${version.modelId}?modelVersionId=${version.id}" target="_blank" rel="noopener noreferrer">${tr('See on Civitai','Civitai에서 보기')} ↗</a>${tool(`${tr('Close','닫기')}<kbd>Esc</kbd>`,'back')}`;
  }
  function modelView(){
    if(!state.detail||!state.version)return '';
    const version=state.version,images=version.images||[],media=images[state.mediaIndex]||images[0],creator=String(version.creator||'').trim(),by=String(media?.username||'').trim();
    const facts=[[tr('Model','모델'),version.modelId],[tr('Version','버전'),version.id],[tr('Published','게시'),version.publishedAt?.slice(0,10)],['AIR',version.air],[tr('Availability','공개 상태'),version.availability]].filter(item=>item[1]);
    const text=String(version.description||'').trim();
    return `<div class="sv-model-scroll" data-c-scroll="detail"><h2>${esc(version.modelName||version.name)}</h2><p class="sv-who">${esc([creator?'@'+creator:'Civitai',version.type,version.baseModel].filter(Boolean).join(' · '))}${ownedVersion(version)?` · <b>${tr('In your library','내 라이브러리에 있음')}</b>`:''}</p>${creator?`<p class="sv-links">${tool('+ '+tr('Add this creator to a feed','이 제작자를 피드에 추가'),'creator-feed','',`data-creator-username="${esc(creator)}"`)}<a class="sv-tool" href="https://civitai.com/user/${esc(encodeURIComponent(creator))}" target="_blank" rel="noopener noreferrer">${tr('Creator page','제작자 페이지')} ↗</a></p>`:''}
<h3>${tr('Version','버전')}</h3><div class="sv-vers">${state.versions.map(item=>`<button type="button" data-c-action="version" data-value="${item.id}" aria-pressed="${item.id===version.id}" ${disabled()}>${esc(item.name)}${item.baseModel&&!bare(item.name).includes(bare(item.baseModel))?`<em>${esc(item.baseModel)}</em>`:''}${ownedVersion(item)?`<small>${tr('have it','보유')}</small>`:''}</button>`).join('')}</div>
${images.length>1?`<h3>${tr('Pictures made with this model','이 모델로 만든 그림')} · ${state.mediaIndex+1} / ${images.length}</h3><div class="sv-samples">${images.map((sample,index)=>`<button type="button" data-c-action="media" data-value="${index}" aria-pressed="${state.mediaIndex===index}" aria-label="${tr('Picture','그림')} ${index+1}">${cover(sample)?`<img src="${esc(cover(sample))}" alt="" loading="lazy">`:''}${sample.type==='video'?'<i>▶</i>':''}</button>`).join('')}</div>`:''}${by||media?.id?`<p class="sv-links sv-by">${by?`<span>${tr('This picture is by','이 그림을 만든 사람')} @${esc(by)}</span>${tool('+ '+tr('Add to a feed','피드에 추가'),'creator-feed','',`data-creator-username="${esc(by)}"`)}`:''}${Number.isSafeInteger(Number(media?.id))&&Number(media.id)>0?`<a class="sv-tool" href="https://civitai.com/images/${Number(media.id)}" target="_blank" rel="noopener noreferrer">${tr('Picture on Civitai','Civitai의 이 그림')} ↗</a>`:''}</p>`:''}
${version.triggerWords?.length?`<h3>${tr('Trigger words · click one to copy it','부르는 낱말 · 누르면 복사')}</h3><div class="sv-trig">${version.triggerWords.map((word,index)=>`<button type="button" data-c-action="copy-trigger" data-value="${index}">${esc(word)}</button>`).join('')}</div><p class="sv-links">${tool(tr('Make a picture with these','이 낱말로 그림 만들기'),'triggers')}</p>`:''}
<h3>${tr('File to download','받을 파일')}</h3><div class="sv-files" data-c-scroll="files">${filesView()}</div>
${version.metadataOnly?'':`<h3>${tr('Where it goes','받을 곳')}</h3><div class="sv-dest">${downloadDestination({disabled:!state.contextReady||state.busy||state.contextLoading})}</div>`}
${text?`<h3>${tr('About this version','이 버전 설명')}</h3><p class="sv-about${state.descOpen?' is-open':''}">${esc(text)}</p>${text.length>260?`<p class="sv-links">${tool(state.descOpen?tr('Show less','줄이기'):tr('Read all of it','전부 읽기'),'desc')}</p>`:''}`:''}
<p class="sv-facts">${facts.map(([label,value])=>`<span>${label} <b>${esc(value)}</b></span>`).join('')}</p></div><footer class="sv-go">${goView()}</footer>`;
  }
  function render(){
    if(!contentRatings.configured)return `<div class="sv sv-gate"><div><small class="sv-eyebrow">${tr('Civitai search','Civitai 검색')}</small><h2>${tr('First choose which content ratings you want to see.','먼저 어떤 등급의 콘텐츠를 볼지 고르세요.')}</h2><p>${tr('The choice applies to Search, Curate and image collections alike.','고른 등급은 검색, 큐레이트, 이미지 컬렉션에 함께 적용됩니다.')}</p>${tool(tr('Choose content ratings','콘텐츠 등급 고르기'),'content-ratings')}</div></div>`;
    return `<div class="sv" data-idle="${!state.started}" data-open="${Boolean(state.detail&&state.version)}"><div class="sv-lamp" aria-hidden="true"><i class="sv-beam"></i><i class="sv-pool"></i></div>
<form id="c-search-form" class="sv-head" autocomplete="off"><small class="sv-eyebrow">${tr('Civitai search','Civitai 검색')}</small><input id="c-query" class="sv-q" aria-label="${tr('Search Civitai','Civitai 검색')}" placeholder="${tr('What are you looking for?','무엇을 찾을까요')}" value="${esc(state.q)}" spellcheck="false" autocomplete="off">
<div class="sv-words"><span class="sv-group" data-sv="types" role="group" aria-label="${tr('Model type','모델 종류')}">${typesView()}</span><span class="sv-group sv-more"><span class="sv-base"><input id="c-base" class="sv-field" value="${esc(state.baseModel)}" placeholder="${tr('Any base model','기반 모델 아무거나')}" aria-label="${tr('Base model','기반 모델')}" aria-haspopup="listbox"><span class="sv-bases" data-sv="bases" role="listbox" aria-label="${tr('Base models','기반 모델 목록')}" hidden></span></span><input id="c-creator" class="sv-field" value="${esc(state.creator)}" placeholder="${tr('Any creator','만든 사람 아무나')}" aria-label="${tr('Creator','제작자')}"></span><span class="sv-group sv-more" data-sv="sorts">${sortsView()}</span></div>
<p class="sv-help" data-sv="help">${helpView()}</p></form>
<button type="button" class="sv-tool sv-ratings" data-c-action="content-ratings" title="${tr('Choose which content ratings to show','표시할 콘텐츠 등급 고르기')}">${tr('Showing','보는 등급')} · ${esc(contentRatingSummary(contentRatings))}</button>
<p class="sv-state" data-sv="state" role="status">${stateView()}</p>
<div class="sv-wall" data-c-scroll="results"><div class="sv-inner" data-sv="wall"></div></div>
<button type="button" class="sv-veil" data-c-action="back" tabindex="-1" aria-label="${tr('Close','닫기')}"></button><figure class="sv-big" data-sv="big" hidden></figure><aside class="sv-model" data-sv="model" aria-label="${tr('Model details','모델 상세')}"></aside>
<dialog id="c-preview-dialog" class="sv-preview" aria-label="${tr('Preview','미리보기')}"><button type="button" data-c-action="close-preview" aria-label="${tr('Close','닫기')}"><span id="c-preview-body"></span></button></dialog></div>`;
  }

  const PAD=()=>(root?.clientWidth||1920)<=1100?28:56;
  // The left edge clears the floating side menu (its right edge + 10px), as the other screens do.
  const LEFT=()=>{const node=root?.ownerDocument.querySelector('#sidebar .sidebar-dock'),dock=node&&logicalRect(node),own=root&&logicalRect(root);return Math.max(PAD(),dock?.width&&own?Math.ceil(dock.right-own.left+10):0);};
  function layout(){
    const wall=root?.querySelector('.sv-wall'),inner=root?.querySelector('.sv-inner');if(!wall||!inner)return;
    const tiles=[...inner.querySelectorAll('.sv-tile')],pad=PAD(),left=LEFT(),W=wall.clientWidth-left-pad,gap=18,cap=54,rowH=Math.max(210,Math.min(520,wall.clientHeight*.34));
    if(W<=0)return;
    const rows=[];let row=[],sum=0;
    for(const node of tiles){const r=Number(node.dataset.r)||.72;row.push([node,r]);sum+=r*rowH+gap;if(sum>W){rows.push(row);row=[];sum=0;}}
    if(row.length)rows.push(row);
    // A tile appears where it belongs; only tiles already on the wall glide when the rows change.
    let y=0;const fresh=[];
    rows.forEach((items,index)=>{
      const total=items.reduce((t,item)=>t+item[1],0);let h=(W-gap*(items.length-1))/total;if(index===rows.length-1&&h>rowH*1.15)h=rowH;let x=left;
      for(const [node,r] of items){const w=r*h;if(!node.dataset.placed){node.dataset.placed='1';node.style.transition='none';fresh.push(node);}node.style.width=w+'px';node.style.height=h+cap+'px';node.style.transform=`translate(${x}px,${y}px)`;x+=w+gap;}
      y+=h+cap+26;
    });
    if(fresh.length){void inner.offsetWidth;for(const node of fresh)node.style.transition='';}
    inner.style.height=tiles.length?y+140+'px':'';root.querySelector('.sv').style.setProperty('--sv-left',LEFT()+'px');root.querySelector('.sv').style.setProperty('--sv-top',wall.offsetTop+'px');
    placeBig();
  }
  function bigBox(){
    const host=root.querySelector('.sv'),wall=root.querySelector('.sv-wall'),images=state.version?.images||[],r=ratioOf(images[state.mediaIndex]||images[0]),pad=PAD();
    const top=wall.offsetTop+6,areaH=host.clientHeight-top-70,areaW=host.clientWidth*.5-LEFT()-30;let h=areaH,w=h*r;if(w>areaW){w=areaW;h=w/r;}
    return {x:LEFT()+(areaW-w)/2,y:top+(areaH-h)/2,w,h};
  }
  function tileBox(){
    const host=root.querySelector('.sv'),node=root.querySelector('.sv-tile.is-sel .sv-ph');if(!node)return null;
    const a=node.getBoundingClientRect(),b=host.getBoundingClientRect(),z=pageZoom();return {x:(a.left-b.left)/z,y:(a.top-b.top)/z,w:a.width/z,h:a.height/z};
  }
  const setBox=(node,box)=>{node.style.width=box.w+'px';node.style.height=box.h+'px';node.style.transform=`translate(${box.x}px,${box.y}px)`;};
  function placeBig(){const big=root?.querySelector('.sv-big');if(big&&!big.hidden&&state.detail&&state.version)setBox(big,bigBox());}
  function paintBig(){
    const big=root.querySelector('.sv-big');if(!big)return;const open=Boolean(state.detail&&state.version);
    clearTimeout(bigTimer);
    if(!open){
      if(big.hidden)return;const back=tileBox();big.dataset.key='';big.classList.add('is-leaving');if(back)setBox(big,back);
      bigTimer=setTimeout(()=>{big.hidden=true;big.classList.remove('is-leaving');big.innerHTML='';},back?460:200);return;
    }
    const key=state.version.id+':'+state.mediaIndex,fresh=big.hidden;
    big.classList.remove('is-leaving');
    if(big.dataset.key!==key){big.dataset.key=key;big.innerHTML=bigView();}
    if(fresh){const from=tileBox();big.hidden=false;if(from){big.style.transition='none';setBox(big,from);void big.offsetWidth;big.style.transition='';}}
    setBox(big,bigBox());
  }
  function part(name,html){const node=root.querySelector(`[data-sv="${name}"]`);if(node&&node.dataset.html!==html){node.dataset.html=html;node.innerHTML=html;return true;}return false;}
  // More results join the end of the wall: tiles already shown stay (no reload, no replayed rise); a new search replaces them.
  function patchWall(){
    const node=root.querySelector('[data-sv="wall"]'),html=wallView();if(!node||node.dataset.html===html)return false;
    const template=root.ownerDocument.createElement('template');template.innerHTML=html;
    const next=[...template.content.children],shown=[...node.children];
    const sameStart=shown.length&&next.length>=shown.length&&shown.every((tile,index)=>tile.classList.contains('sv-tile')&&tile.dataset.modelId===next[index].dataset?.modelId);
    for(const tile of next)tileHtml.set(tile,tile.outerHTML);
    if(!sameStart){node.replaceChildren(...next);}
    else{
      shown.forEach((tile,index)=>{const fresh=next[index];if(tileHtml.get(tile)!==tileHtml.get(fresh)){const style=tile.getAttribute('style');fresh.dataset.placed='1';if(style)fresh.setAttribute('style',style);fresh.style.animation='none';tile.replaceWith(fresh);}});
      node.append(...next.slice(shown.length));
    }
    node.dataset.html=html;return true;
  }
  function captureScroll(){for(const key of Object.keys(scroll)){const node=root?.querySelector(`[data-c-scroll="${key}"]`);if(node)scroll[key]=node.scrollTop;}}
  function refresh({capture=true}={}){
    if(!root?.isConnected)return;if(capture)captureScroll();root.querySelector('#c-download-dialog')?.close();
    let host=root.querySelector('.sv');
    if(!host||host.classList.contains('sv-gate')!==!contentRatings.configured){root.innerHTML=render();host=root.querySelector('.sv');for(const node of root.querySelectorAll('[data-sv]'))node.dataset.html=node.innerHTML;if(contentRatings.configured){root.querySelector('[data-sv=wall]').dataset.html='';watchSize();const active=root.ownerDocument.activeElement;if(!active||active===root.ownerDocument.body)root.querySelector('#c-query')?.focus({preventScroll:true});}}
    if(!contentRatings.configured)return;
    const open=Boolean(state.detail&&state.version);
    host.dataset.idle=String(!state.started);host.dataset.open=String(open);host.dataset.typing=String(Boolean(state.q.trim()));
    const query=root.querySelector('#c-query');if(query&&query.value!==state.q&&root.ownerDocument.activeElement!==query)query.value=state.q;fitQuery();
    for(const [id,key] of [['c-base','baseModel'],['c-creator','creator']]){const input=root.querySelector('#'+id);if(input&&input.value!==state[key]&&root.ownerDocument.activeElement!==input)input.value=state[key];}
    paintBases();
    part('types',typesView());part('sorts',sortsView());part('help',helpView());part('state',stateView());
    const ratings=root.querySelector('.sv-ratings'),summary=`${tr('Showing','보는 등급')} · ${contentRatingSummary(contentRatings)}`;if(ratings&&ratings.textContent!==summary)ratings.textContent=summary;
    const walled=patchWall();
    const chosen=open?String(state.version.modelId||state.version.id):'';
    for(const node of root.querySelectorAll('.sv-tile'))node.classList.toggle('is-sel',node.dataset.modelId===chosen);
    if(walled){stopHover();layout();}
    const model=root.querySelector('[data-sv=model]'),key=open?String(state.version.id):'';
    if(model.dataset.key!==key){model.dataset.key=key;scroll.detail=0;}
    part('model',modelView());
    paintBig();
    root.querySelector('#c-download-dialog')?.remove();
    const review=downloadReview();
    if(review){host.insertAdjacentHTML('beforeend',review);const dialog=root.querySelector('#c-download-dialog');dialog.classList.add('sv-sheet');dialog.innerHTML=`<div class="sv-sheet-body">${dialog.innerHTML}</div>`;dialog.showModal();dialog.oncancel=event=>{event.preventDefault();if(!state.busy){state.downloadPlan=null;state.error='';refresh();}};}
    for(const name of Object.keys(scroll)){const node=root.querySelector(`[data-c-scroll="${name}"]`);if(node&&node.scrollTop!==scroll[name])node.scrollTop=scroll[name];}
  }
  // Base models: a sheet of words under the field that narrows as you type, instead of the browser's full-height list.
  function basesView(){
    const all=state.baseCatalog.length?state.baseCatalog:[...new Set(state.items.flatMap(versionsOf).map(item=>item.baseModel).filter(Boolean))].sort();
    const typed=state.baseModel.trim().toLowerCase(),chosen=all.find(base=>base.toLowerCase()===typed),list=!typed||chosen?all:all.filter(base=>base.toLowerCase().includes(typed));
    const word=(value,label)=>`<button type="button" class="sv-word" role="option" data-c-action="base" data-value="${esc(value)}" aria-selected="${(chosen||'')===value}" aria-pressed="${(chosen||'')===value}">${esc(label)}</button>`;
    return `<small>${typed&&!chosen?tr(`${list.length} of ${all.length} base models`,`기반 모델 ${all.length}개 가운데 ${list.length}개`):tr(`${all.length} base models · type to narrow them down`,`기반 모델 ${all.length}개 · 치면 추려집니다`)}</small><span class="sv-bases-words">${typed&&!chosen?'':word('',tr('Any base model','아무거나'))}${list.map(base=>word(base,base)).join('')}</span>${list.length?'':`<em>${tr('No base model by that name. Press Enter to search with what you typed anyway.','그 이름의 기반 모델이 없습니다. Enter를 누르면 친 글자 그대로 찾습니다.')}</em>`}`;
  }
  function paintBases(){const node=root?.querySelector('[data-sv=bases]');if(!node)return;const open=state.baseOpen&&state.started&&!state.detail;if(open)part('bases',basesView());node.hidden=!open;}
  function fitQuery(){const query=root?.querySelector('#c-query');if(!query)return;const n=query.value.length;query.style.fontSize=!state.started&&n>13?`calc(var(--sv-q) * ${Math.max(.36,13/n).toFixed(3)})`:'';}
  function watchSize(){sizeWatch?.disconnect();const wall=root?.querySelector('.sv-wall');if(!wall)return;wall.onscroll=()=>maybeMore();if(typeof ResizeObserver!=='function')return;sizeWatch=new ResizeObserver(()=>layout());sizeWatch.observe(wall);}
  function stopHover(){clearInterval(hoverTimer);hoverTimer=0;if(hoverTile?.isConnected){const version=findVersion(hoverTile.dataset.value),first=version?.images?.find(image=>cover(image));if(first)swap(hoverTile,cover(first));hoverTile.querySelector('.sv-bars')?.remove();}hoverTile=null;}
  function swap(node,url){
    const layers=[...node.querySelectorAll('.sv-ph>img')];if(layers.length<2)return;const shown=layers.find(layer=>layer.classList.contains('on'))||layers[0],next=layers.find(layer=>layer!==shown);
    if(shown.getAttribute('src')===url)return;next.onload=()=>{next.classList.add('on');shown.classList.remove('on');};next.src=url;
  }
  function startHover(node){
    stopHover();if(!node||state.detail)return;hoverTile=node;
    const covers=(findVersion(node.dataset.value)?.images||[]).map(cover).filter(Boolean).slice(0,6);if(covers.length<2)return;
    const bars=root.ownerDocument.createElement('span');bars.className='sv-bars';bars.innerHTML=covers.map((_,index)=>`<i class="${index?'':'on'}"></i>`).join('');node.querySelector('.sv-ph').append(bars);
    let at=0;hoverTimer=setInterval(()=>{at=(at+1)%covers.length;swap(node,covers[at]);[...bars.children].forEach((bar,index)=>bar.classList.toggle('on',index===at));},1100);
  }
  function clearSearch(){
    clearTimeout(typeTimer);queued=false;pendingSearch=false;state.started=false;state.searched=false;state.submitted=null;state.items=[];state.versions=[];state.version=null;state.cursor=null;state.detail=false;state.error='';state.descOpen=false;
    Object.assign(scroll,{results:0,info:0,files:0,detail:0});refresh({capture:false});
  }
  function launch({force=true}={}){
    clearTimeout(typeTimer);if(!contentRatings.configured)return;
    if(!force&&state.started&&(state.searched&&!state.busy&&same(state.submitted)||state.busy&&same(searchQuery)))return;
    state.started=true;state.detail=false;state.descOpen=false;
    if(state.contextLoading){pendingSearch=true;refresh();return;}
    if(state.busy){if(same(searchQuery)){refresh();return;}queued=true;refresh();return;}
    queued=false;task(()=>search());
  }
  async function search(more=false,submitted=null){
    if(!contentRatings.configured)return;ratingsReload=false;
    const current=generation,query=submitted||(more?state.submitted:wanted());if(!query)return;
    const requestQuery={...query};searchQuery=requestQuery;
    try{
      const result=await api('/api/civitai/search?'+new URLSearchParams({...query,...(more&&state.cursor?{cursor:state.cursor}:{})}));if(current!==generation||!state.started)return;
      const items=result.versions?[...Map.groupBy(result.versions,v=>v.modelId||v.id)].map(([id,versions])=>({id,versions})):result.items||[];
      // Results, their query, and the next-page cursor only advance together.
      state.items=more?[...new Map([...state.items,...items].map(item=>[item.id,item])).values()]:items;state.submitted={...query};state.searched=true;state.cursor=result.nextCursor||null;rememberSearch(query.q);
      if(!more){scroll.results=0;const node=root?.querySelector('[data-c-scroll="results"]');if(node)node.scrollTop=0;state.versions=result.versions||[];state.version=state.versions[0]||null;state.downloadFolderPath='';state.downloadPlan=null;state.detail=!!state.version;state.descOpen=false;state.mediaIndex=0;state.fileId=state.version?.files?.some(file=>file.id===Number(result.fileId))?Number(result.fileId):0;scroll.info=scroll.files=scroll.detail=0;}
    }finally{if(searchQuery===requestQuery)searchQuery=null;}
  }
  function selectVersion(value){
    const version=state.items.flatMap(m=>m.versions||[]).find(v=>v.id===Number(value))||state.versions.find(v=>v.id===Number(value));if(!version)return;
    captureScroll();const item=state.items.find(m=>m.versions?.some(v=>v.id===version.id));if(item)state.versions=item.versions;
    state.version=version;state.downloadFolderPath='';state.downloadPlan=null;state.detail=true;state.descOpen=false;state.mediaIndex=0;state.fileId=0;scroll.info=scroll.files=scroll.detail=0;refresh({capture:false});
  }
  async function refreshPresence(){
    const id=state.version.id,current=generation,version=await api(`/api/civitai/versions/${id}?cached=1`);if(current!==generation||state.version?.id!==id)return;
    state.version=version;state.versions=state.versions.map(v=>v.id===id?version:v);state.items=state.items.map(m=>({...m,versions:m.versions.map(v=>v.id===id?version:v)}));
  }
  function draft(event){const key={'c-query':'q','c-creator':'creator','c-base':'baseModel'}[event.target.id];if(key)state[key]=event.target.value;}
  function maybeMore(){
    const wall=root?.querySelector('.sv-wall');if(!wall||!state.started||!state.searched||!state.cursor||state.busy||state.contextLoading||state.detail||state.error||queued)return;
    if(wall.scrollTop+wall.clientHeight>wall.scrollHeight-700)task(()=>search(true));
  }
  function onKey(event){
    if(event.key!=='Escape'||event.defaultPrevented||!root?.isConnected||root.ownerDocument.querySelector('dialog[open]'))return;
    if(state.baseOpen){event.preventDefault();state.baseOpen=false;paintBases();return;}
    if(state.detail){event.preventDefault();state.detail=false;state.error='';state.descOpen=false;refresh();return;}
    if(state.started||state.q){event.preventDefault();state.q='';const input=root.querySelector('#c-query');if(input){input.value='';input.focus({preventScroll:true});}clearSearch();}
  }
  function bind(){
    root.oninput=event=>{
      draft(event);if(event.target.id==='c-base'){state.baseOpen=true;paintBases();return;}if(event.target.id!=='c-query')return;
      fitQuery();const host=root.querySelector('.sv');if(host)host.dataset.typing=String(Boolean(state.q.trim()));part('help',helpView());
      clearTimeout(typeTimer);const value=state.q.trim();
      if(!value){if(state.started)clearSearch();return;}
      // Typing a name searches by itself after a short pause; an exact address waits for Enter.
      if(value.length>=2&&!exactKind())typeTimer=setTimeout(()=>launch({force:false}),700);
    };
    root.onsubmit=event=>{if(event.target.id!=='c-search-form')return;event.preventDefault();state.baseOpen=false;launch();};
    root.onmousedown=event=>{if(event.target.closest?.('.sv-bases'))event.preventDefault();};
    root.addEventListener('focusin',event=>{if(event.target.id==='c-base'&&!state.baseOpen){state.baseOpen=true;paintBases();}});
    root.addEventListener('focusout',event=>{if(event.target.id==='c-base')setTimeout(()=>{if(root&&root.ownerDocument.activeElement?.id!=='c-base'&&state.baseOpen){state.baseOpen=false;paintBases();}},120);});
    root.onchange=event=>{
      draft(event);
      if((event.target.id==='c-base'||event.target.id==='c-creator')){if(state.started)launch({force:false});return;}
      if(state.busy||state.contextLoading)return;
      if(event.target.dataset?.cFile){const file=state.version?.files?.find(item=>item.id===Number(event.target.dataset.cFile));if(file&&(file.hashes?.SHA256||ownedFile(file))){state.fileId=file.id;refresh();}}
      if(event.target.id==='c-destination'&&state.contextReady){downloadFlow.selectDestination(event.target.value);refresh();}
      if(event.target.id==='c-hide-download-notice')state.hideDownloadNotice=event.target.checked;
    };
    root.onmouseover=event=>{const node=event.target.closest?.('.sv-tile')||null;if(node!==hoverTile)startHover(node);};
    root.onmouseleave=()=>stopHover();
    root.onclick=e=>{
      const b=e.target.closest('[data-c-action]');if(!b||b.disabled)return;const action=b.dataset.cAction,value=b.dataset.value;
      if(action==='content-ratings'){openContentRatings();return;}
      if(action==='close-preview'){root.querySelector('#c-preview-dialog')?.close();return;}
      if(action==='type-filter'||action==='sort'){state[action==='sort'?'sort':'type']=value;if(state.started)launch({force:false});else refresh();return;}
      if(action==='base'){state.baseModel=value;state.baseOpen=false;const input=root.querySelector('#c-base');if(input){input.value=value;input.blur();}if(state.started)launch({force:false});refresh();return;}
      if(action==='hide-owned'){state.hideOwned=!state.hideOwned;refresh();maybeMore();return;}
      if(action==='recent'){const query=state.recent[Number(value)];if(query){state.q=query;const input=root.querySelector('#c-query');if(input)input.value=query;launch();}return;}
      if(action==='back'){state.detail=false;state.error='';state.descOpen=false;refresh();return;}
      if(action==='desc'){state.descOpen=!state.descOpen;refresh();return;}
      if(state.busy||state.contextLoading||!contentRatings.configured)return;
      if(action==='retry-context'){captureScroll();void hydrateContext();return;}
      if(action==='download'&&!state.contextReady)return;
      if(action==='creator-feed'){creatorFeedPicker?.open(b.dataset.creatorUsername,b);return;}
      if(action==='download-settings'){root.querySelector('#c-download-dialog')?.close();state.downloadPlan=null;state.hideDownloadNotice=false;navigate('settings','downloads');return;}
      if(action==='close-download'){state.downloadPlan=null;state.error='';refresh();return;}
      if(action==='preview'){const dialog=root.querySelector('#c-preview-dialog');dialog.querySelector('#c-preview-body').innerHTML=`<img src="${esc(value)}" alt="">`;dialog.showModal();return;}
      if(action==='media'){state.mediaIndex=Number(value);refresh();return;}
      if(action==='version'||action==='open'){selectVersion(value);return;}
      if(action==='triggers'){openPrompt({positive:state.version.triggerWords.join(', '),source:state.version.modelName,sourceReference:{type:'civitai',id:String(state.version.id)}});return;}
      if(action==='owned'){if(state.version.files?.some(f=>f.ownedIds?.includes(value)||f.ownedCopies?.some(copy=>copy.id===value)))openModel(value);return;}
      task(async()=>{
        if(action==='copy-hash'){const hash=state.version.files.find(f=>f.id===Number(value))?.hashes?.SHA256;if(hash){try{await navigator.clipboard.writeText(hash);toast(tr('Copied','복사됨'),{kind:'success'});}catch(error){toast(tr('Could not copy the hash. Select it and copy it manually.','해시를 복사하지 못했습니다. 텍스트를 선택해 직접 복사하세요.'),{kind:'error'});throw error;}}}
        if(action==='copy-trigger'){const word=state.version?.triggerWords?.[Number(value)];if(word){try{await navigator.clipboard.writeText(word);toast(tr('Copied','복사됨'),{kind:'success'});}catch(error){toast(tr('Could not copy. Select the trigger words and copy manually.','복사하지 못했습니다. 트리거 단어를 선택해 직접 복사하세요.'),{kind:'error'});throw error;}}}
        if(action==='presence')await refreshPresence();if(action==='download'&&state.version?.files?.some(file=>file.id===Number(value)&&file.hashes?.SHA256))await requestDownload(Number(value));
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
      // Civitai's own list of base models; without it the field can only suggest what the current results happen to contain.
      if(!state.baseCatalog.length)void api('/api/civitai/curate/catalog').then(catalog=>{state.baseCatalog=Array.isArray(catalog?.baseModels)?catalog.baseModels.filter(base=>typeof base==='string'&&base):[];refresh();}).catch(()=>{});
      if(state.destination&&!state.sources.some(source=>source.id===state.destination))state.destination='';
      refresh({capture:false});
      if(contentRatings.configured&&(pendingSearch||ratingsReload&&state.started)){
        const submitted=pendingSearch?null:state.submitted;pendingSearch=false;state.started=true;await task(()=>search(false,submitted));
      }
    }catch(error){if(current===generation&&error.name!=='AbortError'){state.contextError=error.message;state.contextLoading=false;refresh();}}
    finally{if(current===generation&&state.contextLoading){state.contextLoading=false;refresh();}}
  }
  function mount(element){
    creatorFeedPicker?.destroy();creatorFeedPicker=createCreatorFeedPicker({escapeHtml:esc,toast});root=element;abort=new AbortController();globalThis.document?.body?.classList.add('civitai-search-open','civitai-workbench-page');root.innerHTML='';bind();root.ownerDocument?.addEventListener?.('keydown',onKey);generation++;
    try{const recent=JSON.parse(globalThis.localStorage?.getItem('awiw.civitai.search.recent')||'[]');state.recent=Array.isArray(recent)?recent.filter(value=>typeof value==='string'&&value.length>0&&value.length<=240).slice(0,6):[];}catch{state.recent=[];}
    void hydrateContext();
    root.querySelector('#c-query')?.focus({preventScroll:true});
  }
  function setContentRatings(prefs){
    const next={configured:prefs?.configured===true,mask:Number(prefs?.mask)||0,revision:Number(prefs?.revision)||0,levels:Array.isArray(prefs?.levels)?[...prefs.levels]:[]};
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
  function unmount(){creatorFeedPicker?.destroy();creatorFeedPicker=null;captureScroll();stopHover();clearTimeout(typeTimer);clearTimeout(bigTimer);sizeWatch?.disconnect();sizeWatch=null;queued=false;root?.ownerDocument?.removeEventListener?.('keydown',onKey);generation++;abort?.abort();searchQuery=null;root?.querySelector('#c-download-dialog')?.close();root=null;globalThis.document?.body?.classList.remove('civitai-search-open','civitai-workbench-page');state.busy=false;state.contextLoading=false;state.downloadFolderPath='';state.downloadPlan=null;state.hideDownloadNotice=false;}
  function openSearch(q){state.q=q;state.type='';state.creator='';state.baseModel='';state.detail=false;state.started=true;pendingSearch=true;navigate('civitai/search');}
  return {render,mount,unmount,openSearch,setContentRatings};
}
