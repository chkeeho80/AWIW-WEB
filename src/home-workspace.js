import { registerMessages, t, getLocale } from './i18n.js';
import { renderIcon } from './icons.js';
import { composerRecentPreview } from './composer-recent.js';
import { videoRecentWorkItem } from './composer-recent-video.js';
import { imageRecentWorkItem, imageRecentWorkRequests } from './composer-recent-image.js';
import { homeCatalogReady, homeVoiceReady, homeAppUpdateState, homeReadinessEnvironment } from './home-readiness.js';

registerMessages('home',{
  en:{title:'What will you make?',idea:'Describe what you want to make…',start:'Start creating',resume:'Continue working',recent:'Recent results',allWorks:'Open a workspace',library:'View in library',running:'In progress',queue:'Open queue',noJobs:'No tasks running',environments:'Execution environments',manage:'Manage',registered:'Registered',unavailable:'Could not load this section',loading:'Loading…',noResults:'Your saved results will appear here.',noWorks:'Start a work above. Saved works will appear here.',image:'Image',video:'Video',prompt:'Prompt',music:'Music',voice:'Voice',film:'Film',open:'Open',check:'Check setup',ready:'Connected',unknown:'Not checked',reload:'Refresh',draft:'Saved work',quick:'Create with your local tools',status:'Check models and connections',settings:'AI connections',models:'Model Hub',textIdea:'Your idea opens in a new draft. Generation starts when you choose Generate.'},
  ko:{title:'무엇을 만들까요?',idea:'만들고 싶은 장면이나 내용을 적으세요…',start:'만들기 시작',resume:'이어서 작업',recent:'최근 결과',allWorks:'작업 공간 열기',library:'라이브러리에서 보기',running:'진행 중',queue:'대기열 열기',noJobs:'진행 중인 작업이 없어요',environments:'실행 환경',manage:'관리',registered:'등록됨',unavailable:'이 영역을 불러오지 못했어요',loading:'불러오는 중…',noResults:'저장한 결과가 여기에 나타납니다.',noWorks:'위에서 작업을 시작하세요. 저장한 작업은 여기에 표시됩니다.',image:'이미지',video:'영상',prompt:'프롬프트',music:'음악',voice:'음성',film:'필름',open:'열기',check:'준비 상태 확인',ready:'연결됨',unknown:'확인 전',reload:'새로고침',draft:'저장한 작업',quick:'로컬 도구로 만들기',status:'모델과 연결 확인',settings:'AI 연결 설정',models:'모델 허브',textIdea:'새 초안으로 전달합니다. 생성 버튼을 눌러야 제작이 시작돼요.'}
});
const tr=key=>t('home.'+key),id=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,200}$/.test(value);
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const timestamp=row=>Math.max(0,...['updatedAt','savedAt','createdAt','modified'].map(key=>Date.parse(row?.[key])||0));
const valid=row=>row&&id(row.id)&&!row.deletedAt&&!row.purgedAt&&!row.trashed;
const kinds=['image','video','prompt','music','voice'];
const text=(en,ko)=>getLocale()==='ko'?ko:en;

export function homeWorkRows({video=[],director=[],cached=[]}={}) {
  const rows=[...video.filter(valid).map(videoRecentWorkItem).map(row=>({...row,kind:'video',title:row.name||row.title,href:'#composer/video?'+new URLSearchParams({project:row.id})})),
    ...director.filter(valid).map(row=>({...row,kind:'film',title:row.title||row.name,href:'#director/film?'+new URLSearchParams({project:row.id})})),...cached.filter(valid)];
  const seen=new Set();return rows.filter(row=>row.href&&!seen.has(row.kind+':'+row.id)&&(seen.add(row.kind+':'+row.id),true)).sort((a,b)=>timestamp(b)-timestamp(a)).slice(0,5);
}

function readCachedWorks(storage){
  const rows=[];
  // Use only already-present browser summaries; do not download every full
  // authoring collection merely to display the dashboard.
  for(const kind of ['image','music','voice'])try{
    const raw=storage?.getItem('awiw.composer.works.'+kind+'.v1');if(!raw||raw.length>2_000_000)continue;
    const value=JSON.parse(raw);for(const row of (value?.state?.items||[]).filter(valid).sort((a,b)=>timestamp(b)-timestamp(a)).slice(0,5)){
      const route=kind==='image'&&row.snapshot?.editorVisible?'edit/image':'composer/'+kind;
      const projected=kind==='image'?imageRecentWorkItem(row):row;
      rows.push({...projected,kind,title:row.title,href:'#'+route+'?'+new URLSearchParams({work:row.id})});
    }
  }catch{/* A dashboard never repairs or rewrites saved authoring data. */}
  return rows;
}

function previewMarkup(row){
  const preview=composerRecentPreview(row),assetId=row.thumbnailAssetId||row.preview?.assetId;
  const src=id(assetId)?'/api/gallery/images/'+encodeURIComponent(assetId)+'/thumbnail':preview?.type==='image'?preview.src:preview?.poster;
  if(src)return `<img src="${esc(src)}" alt="" loading="lazy">`;
  if(preview?.type==='video')return `<video data-home-work-video src="${esc(preview.src)}" muted playsinline preload="metadata" aria-label="${esc(row.title)}"></video>`;
  if(preview?.type==='text')return `<span class="home-work-text">${esc(preview.text)}</span>`;
  return renderIcon(row.kind==='video'||row.kind==='film'?'video':row.kind==='music'||row.kind==='voice'?'music':'image',{size:36});
}

export function createHomeWorkspace({openMedia,start,fetcher=(...args)=>fetch(...args),storage}={}) {
  if(storage===undefined)try{storage=globalThis.localStorage;}catch{storage=null;}
  let root,controller,serial=0,kind='video',media=[],works=[],jobs=[],environments=[],errors=new Set(),loading=new Set(),readiness={},appUpdate=null;
  const workSources={video:[],director:[]},imagePreviews=new Map();
  const projectWorks=()=>homeWorkRows({...workSources,cached:readCachedWorks(storage)}).map(row=>imagePreviews.has(row.id)?{...row,...imagePreviews.get(row.id)}:row);
  const link=(href,label,cls='')=>`<a class="${cls}" href="${esc(href)}">${esc(label)}</a>`;
  function render(){return `<div class="home-workspace"><div class="home-main"><section class="home-create"><h1>${tr('title')}</h1><form data-home-create><textarea data-home-idea maxlength="2000" aria-label="${tr('idea')}" placeholder="${tr('idea')}"></textarea><div class="home-create-actions"><div class="home-kinds" role="group" aria-label="${tr('quick')}">${kinds.map(value=>`<button type="button" data-home-kind="${value}" aria-pressed="${value===kind}">${tr(value)}</button>`).join('')}</div><button type="submit" class="button primary">${tr('start')}${renderIcon('move-right',{size:17})}</button></div></form><p class="home-create-note">${tr('textIdea')}</p></section><section class="home-works"><header><h2>${tr('resume')}</h2>${link('#composer/video',tr('allWorks'))}</header><div data-home-works aria-live="polite"></div></section><section class="home-results"><header><h2>${tr('recent')}</h2>${link('#assets/images',tr('library'))}</header><div data-home-results></div></section></div><aside class="home-aside"><section class="home-status-card"><header><h2>${tr('running')}</h2>${link('#tasks/all',tr('queue'))}</header><div data-home-jobs></div></section><section class="home-status-card"><header><h2>${text('Feature readiness','기능 준비 상태')}</h2><button type="button" class="home-status-refresh" data-home-refresh aria-label="${tr('reload')}" title="${tr('reload')}">${renderIcon('refresh-cw',{size:16})}</button></header><div data-home-environments></div><div data-home-readiness></div></section><section class="home-status-card"><header><h2>${text('Things to know','알아둘 것')}</h2>${link('#activity/all',text('Records','기록'))}</header><div data-home-notices></div></section></aside></div>`;}
  function paint(section){if(!root)return;
    const empty=(key,message)=>`<p class="home-empty">${tr(loading.has(key)?'loading':errors.has(key)?'unavailable':message)}</p>`;
    if(!section||section==='works')root.querySelector('[data-home-works]').innerHTML=works.length?`<div class="home-work-grid">${works.map(row=>`<a class="home-work-card" href="${esc(row.href)}"><span class="home-work-thumbnail">${previewMarkup(row)}<span class="home-work-kind">${esc(tr(row.kind))}</span></span><strong>${esc(row.title||tr('draft'))}</strong><small>${timestamp(row)?esc(new Date(timestamp(row)).toLocaleDateString(getLocale())):tr('draft')}</small></a>`).join('')}</div>`:empty('works','noWorks');
    if(!section||section==='media')root.querySelector('[data-home-results]').innerHTML=media.length?`<div class="home-result-grid">${media.map(row=>`<button class="home-result-card" type="button" data-home-asset="${esc(row.id)}" data-home-media="${esc(row.mediaType)}" aria-label="${esc(row.name||row.file)}">${row.mediaType==='audio'?renderIcon('music',{size:30}):`<img src="/api/gallery/images/${encodeURIComponent(row.id)}/thumbnail" alt="" loading="lazy">`}<span>${esc(row.name||row.file)}</span></button>`).join('')}</div>`:empty('media','noResults');
    if(!section||section==='jobs')root.querySelector('[data-home-jobs]').innerHTML=jobs.length?jobs.map(row=>{const progress=row.progress,total=Number(progress?.total),done=Number(progress?.completed),known=total>0&&Number.isFinite(done),pct=known?Math.min(100,Math.max(0,done/total*100)):null;return `<a class="home-job" href="#tasks/all?id=${encodeURIComponent(row.id)}"><strong>${esc(row[getLocale()==='ko'?'titleKo':'titleEn']||row.titleEn||row.titleKo||row.id)}</strong><small>${esc(row.target||row.phase||'')}</small>${pct!==null?`<progress max="100" value="${pct}" aria-label="${esc(row.target||row.phase||tr('running'))}"></progress><span>${Math.floor(pct)}%</span>`:''}</a>`;}).join(''):empty('jobs','noJobs');
    if(!section||section==='environments'){
      const environment=homeReadinessEnvironment(environments);
      root.querySelector('[data-home-environments]').innerHTML=environment
        ? `<a class="home-environment" href="#comfy/launcher" title="${esc(tr('manage'))}"><span>${esc(environment.name)}</span>${renderIcon('arrow-up-right',{size:14})}</a>`
        : `<a class="home-environment" href="#comfy/launcher"><span>${tr(loading.has('environments')?'loading':errors.has('environments')?'unavailable':'check')}</span>${renderIcon('arrow-up-right',{size:14})}</a>`;
    }
    if(!section||section==='readiness')root.querySelector('[data-home-readiness]').innerHTML=[
      ['image',text('Image generation','이미지 생성'),'#composer/image'],['video',text('Video generation','영상 생성'),'#composer/video'],
      ['music',text('Music generation','음악 생성'),'#composer/music'],['tts',text('Voice generation','음성 생성'),'#composer/voice'],
      ['stt',text('Transcription','받아쓰기'),'#composer/voice'],['local',text('Local AI assistant','로컬 AI 도우미'),'#settings/ai-connections']
    ].map(([key,label,href])=>`<a class="home-readiness-row" href="${href}" data-home-feature="${key}"><span>${label}</span><small class="${readiness[key]===true?'is-ready':''}">${readiness[key]===undefined?tr(loading.has('readiness')?'loading':'unknown'):readiness[key]===true?text('Available','사용 가능'):text('Check setup','준비 필요')}</small></a>`).join('');
    if(!section||section==='notices'){
      const state=homeAppUpdateState(appUpdate),label={available:text('Update available','새 버전 있음'),current:text('Up to date','최신 버전'),checking:text('Checking…','확인 중…'),error:text('Last check failed','마지막 확인 실패'),unknown:tr(loading.has('notices')?'loading':'unknown')}[state];
      root.querySelector('[data-home-notices]').innerHTML=`<a class="home-notice" href="#settings/updates"><span>AWIW ${text('updates','업데이트')}</span><small class="${state==='available'?'is-update':''}">${label}</small></a><a class="home-notice" href="#comfy/updates"><span>ComfyUI ${text('updates','업데이트')}</span><small>${text('Review updates','업데이트 보기')}</small></a><a class="home-notice" href="#civitai/updates"><span>Civitai ${text('news and updates','소식 · 업데이트')}</span><small>${text('View','보기')}</small></a>`;
    }
    root.dataset.homeState=loading.size?'loading':errors.size?'partial':'ready';
    for(const [key,attribute] of [['works','works'],['media','results'],['jobs','jobs'],['environments','environments'],['readiness','readiness'],['notices','notices']]){
      const target=root.querySelector('[data-home-'+attribute+']');target.dataset.state=loading.has(key)?'loading':errors.has(key)?'error':'ready';target.setAttribute('aria-busy',String(loading.has(key)));
    }
  }
  async function load(){if(!root)return;const own=++serial;controller?.abort();controller=new root.ownerDocument.defaultView.AbortController();const signal=controller.signal;
    errors=new Set();loading=new Set(['media','jobs','environments','works','readiness','notices']);let workPending=2;
    readiness={};appUpdate=null;
    imagePreviews.clear();works=projectWorks();paint();
    const read=async(path,key,accept)=>{
      const request=new root.ownerDocument.defaultView.AbortController();
      const abort=()=>request.abort();signal.addEventListener('abort',abort,{once:true});
      const timeout=setTimeout(()=>request.abort(),15_000);
      try{
        const response=await fetcher(path,{signal:request.signal,cache:'no-store'});if(!response.ok)throw new Error('read');
        const payload=await response.json(),items=payload?.items??payload?.data?.items;
        if(!Array.isArray(items))throw new Error('items');
        if(root&&own===serial)accept(items);
      }catch(error){if(root&&own===serial&&!signal.aborted)errors.add(key);}
      finally{
        clearTimeout(timeout);signal.removeEventListener('abort',abort);
        if(root&&own===serial){if(key!=='works'||!--workPending)loading.delete(key);paint(key);}
      }
    };
    // Each section is useful independently: a slow owner must never hold back
    // already-returned results, saved works, or connection summaries.
    const environmentRead=read('/api/comfy/environments','environments',items=>{environments=items.slice(0,5);});
    await Promise.allSettled([
      read('/api/gallery/images?mediaType=all&availability=available&limit=9&offset=0','media',items=>{media=items.filter(valid).slice(0,9);}),
      read('/api/activity/work?limit=3','jobs',items=>{jobs=items.filter(row=>typeof row.id==='string'&&row.id.length>0&&row.id.length<2000).slice(0,3);}),
      environmentRead,loadSupport(own,signal,environmentRead),
      ...['video','director'].map(source=>read(source==='video'?'/api/comfy/video/projects':'/api/director/projects','works',items=>{workSources[source]=items;works=projectWorks();}))
    ]);
    if(root&&own===serial)await hydrateImages(own,signal);
  }
  async function loadSupport(own,signal,environmentRead){
    const current=()=>root&&own===serial&&!signal.aborted;
    const inspect=async(path,accept)=>{
      const request=new AbortController(),abort=()=>request.abort();signal.addEventListener('abort',abort,{once:true});
      const timer=setTimeout(abort,12_000);
      try{const response=await fetcher(path,{signal:request.signal,cache:'no-store'});if(!response.ok)return;const data=await response.json();if(current())accept(data);}
      catch{/* An unavailable owner stays unconfirmed, never falsely ready. */}
      finally{clearTimeout(timer);signal.removeEventListener('abort',abort);if(current())paint('readiness');}
    };
    const update=inspect('/api/app/updates',value=>{appUpdate=value;}).finally(()=>{if(current()){loading.delete('notices');paint('notices');}});
    const local=inspect('/api/prompts/ai/status',value=>{if(typeof value.runtime?.ready==='boolean')readiness.local=value.runtime.ready;});
    const voice=inspect('/api/voice/catalog',value=>{if(value.tts||value.ttsModels||value.cosy)readiness.tts=homeVoiceReady(value,'tts');if(value.stt||value.asr||value.whisper)readiness.stt=homeVoiceReady(value,'stt');});
    await environmentRead;
    const environment=homeReadinessEnvironment(environments);
    // Inspect one connected environment or the registered new-work default.
    // On first launch the connection summary may still be unchecked even
    // though the engine is running. Catalog owners check readiness without
    // starting an engine, scanning every environment or submitting a workflow.
    const catalogs=environment?['image','video','music'].map(kind=>inspect(`/api/comfy/environments/${encodeURIComponent(environment.id)}/${kind}/catalog`,value=>{if(Array.isArray(value.recipes))readiness[kind]=homeCatalogReady(value);})):[];
    await Promise.allSettled([local,voice,update,...catalogs]);
    if(current()){loading.delete('readiness');paint('readiness');}
  }
  async function hydrateImages(own,signal){
    const queue=works.filter(row=>row.kind==='image'&&!row.preview&&imageRecentWorkRequests(row).length);
    const worker=async()=>{while(queue.length&&root&&own===serial&&!signal.aborted){
      const row=queue.shift(),jobs=[];
      for(const request of imageRecentWorkRequests(row)){
        if(!root||own!==serial||signal.aborted)return;
        try{
          const response=await fetcher(`/api/comfy/environments/${encodeURIComponent(request.environmentId)}/image/jobs/${encodeURIComponent(request.promptId)}?view=recent`,{signal,cache:'no-store'});
          if(!response.ok)continue;const value=await response.json(),job=value.job||value;
          if(job.promptId!==request.promptId||job.environmentId!==request.environmentId)continue;
          jobs.push(job);const item=imageRecentWorkItem(row,jobs);
          if(!item.preview)continue;
          if(!root||own!==serial||signal.aborted)return;
          imagePreviews.set(row.id,{preview:item.preview,previewStatus:item.previewStatus});works=projectWorks();paint('works');break;
        }catch(error){if(signal.aborted||error.name==='AbortError')return;}
      }
    }};
    await Promise.allSettled([worker(),worker()]);
  }
  function seekPreview(event){const video=event.target;if(video.matches?.('[data-home-work-video]')&&Number.isFinite(video.duration)&&video.duration>0)try{video.currentTime=Math.min(.1,video.duration/2);}catch{/* Display only the first decoded frame. */}}
  function mount(element){unmount();root=element;root.innerHTML=render();paint();root.addEventListener('loadedmetadata',seekPreview,true);root.onclick=event=>{const select=event.target.closest('[data-home-kind]');if(select){kind=select.dataset.homeKind;for(const button of root.querySelectorAll('[data-home-kind]'))button.setAttribute('aria-pressed',String(button.dataset.homeKind===kind));}const asset=event.target.closest('[data-home-asset]');if(asset)openMedia?.(asset.dataset.homeAsset,{mediaType:asset.dataset.homeMedia});if(event.target.closest('[data-home-refresh]'))void load();};root.querySelector('form').onsubmit=event=>{event.preventDefault();start?.(kind,root.querySelector('[data-home-idea]').value.trim());};void load();}
  function unmount(){serial++;controller?.abort();if(root){root.removeEventListener('loadedmetadata',seekPreview,true);root.onclick=null;const form=root.querySelector('form');if(form)form.onsubmit=null;}root=null;}
  return{render,mount,unmount};
}
