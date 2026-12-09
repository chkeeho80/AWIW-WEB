import { t, getLocale, registerMessages } from './i18n.js';
import { galleryMessages } from './locales/gallery.js';
import { classifyModelFamily, FAMILY_DESCRIPTIONS } from './model-families.js';
import { renderAssetDetail, createAssetDetailMotion, patchAssetDetail, patchAssetDetailContent, assetDetailScrollSelectors } from './asset-detail.js';
import { isMotionReduced } from './motion.js';
import { createGalleryPreviewLoader } from './gallery-preview.js';
import { createAssetVideos } from './asset-video.js';
import { createAssetDelete } from './asset-delete.js';
import { createAssetRecordRemoval } from './asset-record-remove.js';
import { createAssetMove } from './asset-move.js';
import { bindAssetMoveDrag } from './asset-operations.js';
import { createGalleryComparison } from './gallery-comparison.js';
import { galleryMetadataFormatLabel } from './gallery-metadata-labels.js';
import { isSourceRunning, sourceProgress, renderSourceProgress, renderAssetProgress, createLocalProgressDismissal } from './asset-progress.js';
import { patchAssetWorkspace } from './asset-dom.js';
import { renderFolderBrowserEntry } from './folder-browser.js';
import { buildGalleryFolderTree, folderTreeKey } from './gallery-folder-tree.js';
import { renderAssetViewSwitch } from './asset-library-controls.js';
import { createJustifiedGrid, cardRatio, ROW_HEIGHT_MIN, ROW_HEIGHT_MAX } from './gallery-justified.js';
import { createAssetNavigationPanel, renderAssetNavigationActions } from './asset-navigation-panel.js';
import { createAssetFolderSort } from './asset-folder-sort.js';
import { relatedModelTarget, relatedPreviewUrl, renderRelatedAssetCard, handleRelatedPreviewError } from './related-assets.js';
import {createGalleryModelSearch,hasLookupIdentity} from './gallery-model-search.js';
import {createGalleryFilenameLookup} from './gallery-filename-lookup.js';
import { createMetadataWorkflowDraft } from './comfy-metadata-workflow.js';
import { createGalleryTags } from './gallery-tags.js';
import { imageGenerationSettings } from './image-generation-settings.js';
import { renderGalleryPostprocessing } from './gallery-postprocessing.js';
import { galleryGenerationDisplay } from './gallery-generation-display.js';
import { createGalleryAudioWaveforms } from './gallery-audio-waveforms.js';
import { renderAudioStage, bindAudioStage, toggleAudioStage } from './gallery-audio-stage.js';
registerMessages('gallery',galleryMessages);
registerMessages('gallery',{
 en:{select:'Select',done:'Done',selectedCount:'{count} selected',selectLoaded:'Select loaded',clearSelection:'Clear selection',favoriteSelected:'Favorite selected',unfavoriteSelected:'Remove favorites',chooseCollection:'Choose collection',addSelected:'Add to collection',removeSelected:'Remove from collection',studioSelected:'Create Civitai draft',selectionLimit:'Select at most 500 images.',studioLimit:'A Civitai draft can contain up to 20 images.',watchFolder:'Watch this folder for changes',watchHelp:'New folders automatically detect added, changed and deleted files. Turn this off to update only when you rescan or restart AWIW.',watching:'Watching for changes',thumbnailUnavailable:'Thumbnail unavailable'},
 ko:{select:'선택',done:'완료',selectedCount:'{count}개 선택',selectLoaded:'불러온 항목 선택',clearSelection:'선택 해제',favoriteSelected:'선택 항목 즐겨찾기',unfavoriteSelected:'즐겨찾기 해제',chooseCollection:'컬렉션 선택',addSelected:'컬렉션에 추가',removeSelected:'컬렉션에서 제거',studioSelected:'Civitai 초안 만들기',selectionLimit:'최대 500개의 이미지를 선택할 수 있습니다.',studioLimit:'Civitai 초안에는 최대 20개의 이미지를 넣을 수 있습니다.',watchFolder:'이 폴더의 변경 감시',watchHelp:'새로 등록한 폴더는 파일 추가·변경·삭제를 자동으로 감지합니다. 끄면 직접 다시 스캔하거나 AWIW를 다시 실행할 때 갱신합니다.',watching:'변경 감시 중',thumbnailUnavailable:'썸네일을 표시할 수 없습니다.'}
});

export function galleryRelationConfidence(relation){
 const evidence=[relation?.remote?.confidence,...(relation?.candidates||[]).map(item=>item.confidence)];
 return ['exact','resource','candidate'].find(level=>evidence.includes(level))||'unresolved';
}

export function galleryBaseModelCode(value){
 const {family}=classifyModelFamily({group:'loras',path:'image',base:value});
 return family==='OTHER'?'':family;
}

export const isGalleryVideo=item=>item?.mediaType==='video';
export const isGalleryAudio=item=>item?.mediaType==='audio';
const isStillImage=item=>!isGalleryVideo(item)&&!isGalleryAudio(item);
export function galleryVideoDuration(value){
 if(value===null||value===undefined||value==='')return'';
 const seconds=Math.floor(Number(value));if(!Number.isFinite(seconds)||seconds<0)return'';
 const hours=Math.floor(seconds/3600),minutes=Math.floor(seconds%3600/60),remaining=String(seconds%60).padStart(2,'0');
 return hours?hours+':'+String(minutes).padStart(2,'0')+':'+remaining:minutes+':'+remaining;
}

export function galleryGenerationParameters(parameters=[]){
 const aliases={steps:'Steps',cfg:'CFG','cfg scale':'CFG',seed:'Seed','noise seed':'Seed',sampler:'Sampler','sampler name':'Sampler',scheduler:'Scheduler','scheduler name':'Scheduler','schedule type':'Scheduler'};
 const primary=new Map(),extra=[];
 for(const parameter of parameters){const label=aliases[String(parameter.label||'').trim().toLowerCase()];if(label&&!primary.has(label))primary.set(label,{...parameter,label});else extra.push(parameter);}
 return{primary:['Steps','CFG','Seed','Sampler','Scheduler'].filter(label=>primary.has(label)).map(label=>primary.get(label)),extra};
}

export function createGallery({mediaType='',icon=()=>'',escapeHtml,toast=()=>{},navigate=()=>{},openPrompt,openPromptReference,openModel,openSearch,openWorkflow,openMetadataWorkflow,openStudio,openMotion,openImage,openImageSettings,openVideo,openVideoSettings,sendVideo,openVideoEdit,openMusic,openMusicVideo,openMusicVideoWork,openRadio,openVoice,openMedia,onDetailChange=()=>{}}={}){
 const esc=v=>escapeHtml?escapeHtml(String(v??'')):String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const fixedMediaType=['image','video','audio'].includes(mediaType)?mediaType:'',assetLeaf=fixedMediaType==='audio'?'music':fixedMediaType==='video'?'videos':'images';
 const canAnalyzeImage=item=>item?.availability==='available'&&isStillImage(item)&&['png','jpg','jpeg','webp'].includes(String(item.format||'').toLowerCase());
 const scopedKeys=new Set(['all','count','countOne','images','empty','emptyHelp','emptyCategory','noResults','localLibrary','localLibraryOne','folderSummary','search','syncing','syncingHelp','selectionLimit']);
 const tr=(key,v)=>{if(key==='count'&&Number(v?.count)===1&&getLocale()==='en')key='countOne';return t('gallery.'+(fixedMediaType&&scopedKeys.has(key)?fixedMediaType+'.':'')+key,v);},txt=(key,v)=>esc(tr(key,v)),enc=encodeURIComponent;
 const navigationPanel=createAssetNavigationPanel({key:'gallery-'+(fixedMediaType||'mixed'),externalResize:true});
 const folderSort=createAssetFolderSort({key:assetLeaf});
 const scopedPath=path=>path+(fixedMediaType?'?mediaType='+fixedMediaType:'');
 const sharedSource=source=>source.sharedProgress?{...source,progress:source.sharedProgress}:source;
 const formats=fixedMediaType==='image'?['png','jpg','webp','avif']:fixedMediaType==='video'?['mp4','webm','mov','m4v','mkv','avi']:fixedMediaType==='audio'?['flac','mp3','wav','ogg','oga','opus','m4a','aac']:['png','jpg','webp','avif','mp4','webm','mov','m4v','mkv','avi'];
 const textFilterKeys=fixedMediaType==='audio'?[]:['minWidth','minHeight','baseModel','tag'];
 const presenceFilterKeys=['metadata','workflow'];
 const filterKeys=['availability',...presenceFilterKeys,...textFilterKeys,...(fixedMediaType==='audio'?['audioKind']:['modelFamily'])];
 const relationModels=new Map(),relationRequests=new Map();
 const progressSummary=createLocalProgressDismissal({storageKey:fixedMediaType?`awiw.gallery.${fixedMediaType}.dismissed-local-summary.v1`:'awiw.gallery.dismissed-local-summary.v1'});
 let issuesSequence=0;
 const state={sources:[],sourcesLoaded:false,listLoaded:false,items:[],folders:[],collections:[],total:0,favorites:0,searchIndex:null,q:'',sourceId:'all',folder:'all',format:'all',mediaType:fixedMediaType||'all',availability:'',metadata:'',workflow:'',minWidth:'',minHeight:'',baseModel:'',tag:'',filtersOpen:false,favorite:false,collectionId:'',origin:'library',originWork:'',originState:'used',origins:null,sort:'recent',view:'large',selected:'',detail:null,loading:true,detailLoading:false,error:'',detailError:'',manage:false,browse:false,directory:null,path:'',busy:false,sourceSelection:new Map(),sourceResults:[],sourceBusy:false,edit:false,editDraft:null,preview:false,zoom:false,comparison:null,newCollection:false,collectionName:'',quickId:'',quickDetail:null,quickLoading:false,quickError:'',detailTab:'generation'};
 Object.assign(state,{modelFamily:'',typeFacets:null,typeFacetsAt:0,typeFacetsLoading:false,typeFacetsError:'',audioKind:'',quickOpen:false});
 let quickSequence=0;
 const quickMarkup=new WeakMap();
 // (2026-12-08) Images and Videos show their cards in justified rows with the day's name above it (gallery-justified.js),
 // sized by a slider. On wide screens the quick preview can be put away by one button that sits in its head while it is
 // open and at the end of the row above the cards while it is closed; that choice is kept per library.
 const dayKeyOf=item=>{const t=new Date(item?.modified||0);return Number.isNaN(t.getTime())||!item?.modified?'':t.getFullYear()+'-'+String(t.getMonth()+1).padStart(2,'0')+'-'+String(t.getDate()).padStart(2,'0');};
 function dayLabelOf(key){if(!key)return '';const ko=getLocale()==='ko',[y,m,d]=key.split('-').map(Number),day=new Date(y,m-1,d),now=new Date(),today=new Date(now.getFullYear(),now.getMonth(),now.getDate()),diff=Math.round((today-day)/864e5);
  if(diff===0)return ko?'오늘':'Today';if(diff===1)return ko?'어제':'Yesterday';
  if(ko)return (y!==now.getFullYear()?y+'년 ':'')+m+'월 '+d+'일 '+'일월화수목금토'[day.getDay()]+'요일';
  return day.toLocaleDateString('en-US',{weekday:'short',month:'short',day:'numeric',...(y!==now.getFullYear()?{year:'numeric'}:{})});}
 const justified=createJustifiedGrid({key:fixedMediaType||'mixed',label:node=>esc(node.dataset.dayLabel||''),
  count:(day,cards)=>cards.filter(card=>card.day===day).length.toLocaleString(getLocale()==='ko'?'ko-KR':'en-US'),
  options:()=>({days:['recent','oldest'].includes(state.sort),complete:state.items.length>=state.total,selecting:state.selectionMode,selectDay:getLocale()==='ko'?'이 날 모두 고르기':'Pick this day',dayPicked:day=>{const list=state.items.filter(item=>dayKeyOf(item)===day);return list.length>0&&list.every(item=>state.selectedIds.has(item.id));}})});
 const QUICK_SHUT_KEY='awiw.gallery.quick-shut.'+(fixedMediaType||'mixed');
 let quickShut=(()=>{try{return globalThis.localStorage?.getItem(QUICK_SHUT_KEY)==='1';}catch{return false;}})();
 const quickShutLabel=()=>getLocale()==='ko'?(quickShut?'빠른 보기 열기':'빠른 보기 접기'):(quickShut?'Show the quick preview':'Put the quick preview away');
 let root=null,events=null,timer=null,queryTimer=null,seq=0,detailSeq=0,quietDetailSeq=0,directorySeq=0,detailRefreshKey='',active=0,pendingOpen=null,scopeMarkup='',workspaceMarkup='',headerMarkup='',sourcesMarkup='',browserPosition=null,closingDetail=null;const requests=new Set();
 const motion=createAssetDetailMotion({getRoot:()=>root});
 const previewLoader=createGalleryPreviewLoader({getRoot:()=>root});
 const videos=createAssetVideos({getRoot:()=>root});
 const audioWaveforms=createGalleryAudioWaveforms({getRoot:()=>root,request:api,unavailableText:()=>getLocale()==='ko'?'파형 없음':'Waveform unavailable'});
 const detailSnapshots=new Map(),annotationResets=new Map();let detailReadToken=0;
 const tags=createGalleryTags({request:api,getDetail:()=>state.detail,escapeHtml:esc,translate:tr,onChange:redrawDetailBackground,isBlocked:id=>annotationResets.has(id),onSaved:(detail,id)=>{
  detailSnapshots.delete(id);if(root&&state.selected===id){quietDetailSeq++;detailRefreshKey='';state.detail={...state.detail,annotation:{...state.detail.annotation,tags:detail.annotation.tags}};state.detailError='';redrawDetailBackground();toast(tr('tagsSaved'),{kind:'success'});}
  if(root)void refresh(false,{background:true});
 }});
 async function assetsChanged(assets){if(!root)return;if(assets.some(asset=>asset.id===state.selected))await closeDetail();for(const asset of assets){detailSnapshots.delete(asset.id);previewLoader.invalidate(asset.id);state.selectedIds?.delete(asset.id);}if(root)await refresh();}
 const assetDelete=createAssetDelete({escapeHtml:esc,toast,onApplied:assetsChanged});
 const assetRecordRemoval=createAssetRecordRemoval({request:api,escapeHtml:esc,toast,onApplied:assetsChanged});
 const assetMove=createAssetMove({escapeHtml:esc,toast,onApplied:assetsChanged});
 const selectedAssets=()=>state.items.filter(item=>state.selectedIds.has(item.id)).map(item=>({...item,kind:'image'}));
 const selectionAvailable=()=>state.selectedIds.size>0&&selectedAssets().length===state.selectedIds.size&&selectedAssets().every(item=>item.availability==='available');
 const selectionMissing=()=>state.selectedIds.size>0&&selectedAssets().length===state.selectedIds.size&&selectedAssets().every(item=>item.availability==='missing');
 const removeRecordButton=()=>btn(getLocale()==='ko'?'없는 파일의 기록 삭제…':'Remove missing record…','remove-record');
 state.filenameLookupError='';
 const filenameLookup=createGalleryFilenameLookup({request:api,getDetail:()=>state.detail,onDetail:detail=>{
  if(!root||state.selected!==detail.id)return;
  state.filenameLookupError='';
  // Keep an active prompt editor and its original metadata untouched.
  state.detail={...state.detail,relations:detail.relations,summary:detail.summary};
  detailSnapshots.delete(detail.id);redrawRelatedBackground();void loadRelationModels(state.detail);
 },onError:error=>{if(root&&state.detail){state.filenameLookupError=error.message;redrawRelatedBackground();}}});
 const modelSearch=createGalleryModelSearch({request:api,getDetail:()=>state.detail,openModel,onLinked:detail=>{
  if(!root||state.selected!==detail.id)return;
  filenameLookup.stop();detailSnapshots.delete(detail.id);state.detail=detail;state.detailError='';redrawDetailBackground();loadRelationModels(detail);filenameLookup.start();toast(tr('modelLinkSaved'),{kind:'success'});
 }});
 state.comparisonPosition=50;
 const comparisonControl=createGalleryComparison({getRoot:()=>root,onChange:value=>state.comparisonPosition=value,valueText:value=>tr('comparePosition',{left:value,right:100-value})});
 let rawOpen=false,rawValue=null,rawText='';
 const btn=(label,action,value='',extra='')=>`<button type="button" class="button" data-g-action="${action}" data-value="${esc(value)}" ${extra}>${label}</button>`;
 const option=(v,label,current)=>`<option value="${esc(v)}" ${v===current?'selected':''}>${esc(label)}</option>`;
 const bytes=n=>!Number.isFinite(n)?'—':n<1024?`${n} B`:n<1048576?`${(n/1024).toFixed(1)} KB`:`${(n/1048576).toFixed(1)} MB`;
 const date=v=>new Date(v).toLocaleString(getLocale()==='ko'?'ko-KR':'en-US');
 const facts=rows=>`<dl class="gallery-facts">${rows.filter(([,v])=>v!==undefined&&v!==null&&v!=='').map(([k,v,wide])=>`<div${wide?' class="gallery-fact-wide"':''}><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>`;
 function videoFacts(item){
  if(!isGalleryVideo(item))return[];
  const data=item.summary?.video||item.metadata?.video||{},frameRate=Number(item.frameRate??data.frameRate),hasAudio=item.hasAudio??data.hasAudio;
  return [[tr('frameRate'),Number.isFinite(frameRate)&&frameRate>0?Number(frameRate.toFixed(2))+' FPS':''],[tr('audioTrack'),typeof hasAudio==='boolean'?tr(hasAudio?'withAudio':'silentVideo'):'']].filter(([,value])=>value!=='');
 }
 const notice=message=>message?`<div class="gallery-notice" role="alert">${esc(message)}</div>`:'';
 async function api(path,method='GET',body){const controller=new AbortController();requests.add(controller);try{const response=await fetch(path,{method,signal:controller.signal,cache:'no-store',headers:method==='GET'?{Accept:'application/json'}:{'Content-Type':'application/json','X-AWIW-Request':'1'},...(body!==undefined?{body:JSON.stringify(body)}:{})});const value=await response.json();if(!response.ok)throw Object.assign(new Error(value?.error?.message||tr('requestFailed')),{status:response.status});return value;}finally{requests.delete(controller);}}
 state.selectionMode=false;state.selectedIds=new Set();state.bulkCollection='';
 state.manageError='';state.directoryError='';state.directoryPath='';state.expandedSources=new Set();state.removeSource='';state.sourceActions=new Set();
 state.expandedFolders=new Set();
 Object.assign(state,{issuesOpen:false,issuesLoading:false,issueSource:'',issueItems:[],issueTotal:0,issueError:''});
 const issueCount=sources=>sources.reduce((sum,s)=>sum+['metadata','thumbnails','search','relations'].reduce((n,key)=>n+Number(s.progress?.[key]?.failed||0)+Number(s.progress?.[key]?.skipped||0),0),0);
 function issuesButton(sourceId=''){const total=issueCount(sourceId?state.sources.filter(s=>s.id===sourceId):state.sources);return total?btn(txt('reviewScanResults',{count:total}),'scan-results',sourceId):'';}
 function issueExplanation(item){
  const key={'metadata-unsupported':'issueMetadataUnsupported','thumbnail-input-limit':'issueInputLimit','thumbnail-pixel-limit':'issuePixelLimit','thumbnail-output-limit':'issueOutputLimit','file-unavailable':'issueFileUnavailable','file-changed':'issueFileChanged','permission-denied':'issuePermission'}[item.reasonCode]||({metadata:'issueMetadataFailed',thumbnails:'issueThumbnailFailed',search:'issueSearchFailed',relations:'issueRelationsFailed'}[item.stage]||'issueUnknown');
  return txt(key,{size:(Number(item.size||0)/1048576).toFixed(2),limit:(Number(item.limitBytes||0)/1048576).toFixed(0)});
 }
 function issuesDialog(){return `<dialog class="gallery-issues-dialog" data-g-dialog="issues" aria-labelledby="gallery-issues-title"><header class="gallery-dialog-header"><h2 id="gallery-issues-title">${txt('scanResultsTitle')}</h2><button type="button" class="icon-button" data-g-action="close-issues" aria-label="${txt('closeScanResults')}">${icon('x')}</button></header><p class="muted">${txt('scanResultsHelp')}</p><div class="gallery-actions">${btn(txt('refreshScanResults'),'refresh-scan-results','',state.issuesLoading?'disabled':'')}<span role="status">${state.issuesLoading&&!state.issueItems.length?txt('loadingScanResults'):txt('loadedScanResults',{count:state.issueItems.length,total:state.issueTotal})}</span></div>${notice(state.issueError)}<div class="gallery-issues-list" aria-busy="${state.issuesLoading}">${state.issueItems.map(item=>`<article class="gallery-issue" data-g-issue="${esc(item.id)}"><div class="gallery-issue-heading"><h3>${esc(item.file)}</h3><span class="gallery-issue-state ${item.status==='skipped'?'skipped':'failed'}">${txt(item.status==='skipped'?'issueSkipped':'issueFailed')} · ${esc(t('assetProgress.'+(['metadata','thumbnails','search','relations'].includes(item.stage)?item.stage:'metadata')))}</span></div><p class="gallery-issue-path">${esc(item.sourceName)} · ${esc(item.relativePath)}</p><p>${issueExplanation(item)}</p><p class="muted">${txt(item.reasonCode==='metadata-unsupported'?'issueUnsupportedHelp':item.status==='skipped'?'issueSkippedHelp':'issueFailedHelp')}</p><div class="gallery-actions">${btn(txt('reviewIssueImage'),'review-issue-image',item.assetId)}${btn(txt('issueFolderControls'),'issue-folder-controls',item.sourceId)}</div><details data-g-issue-detail="${esc(item.id)}"><summary>${txt('issueTechnicalDetails')}</summary><pre>${esc(item.error||tr('issueUnknown'))}</pre></details></article>`).join('')}</div>${!state.issuesLoading&&!state.issueError&&!state.issueItems.length?`<p>${txt('noScanIssues')}</p>`:''}${state.issueItems.length<state.issueTotal?`<div class="gallery-actions gallery-issues-more">${btn(txt('loadMore'),'more-scan-results','',state.issuesLoading?'disabled':'')}</div>`:''}</dialog>`;}
 async function loadIssues({append=false}={}){
  if(state.issuesLoading)return;const epoch=active,sequence=++issuesSequence,offset=append?state.issueItems.length:0;
  state.issuesLoading=true;state.issueError='';redraw();
  try{const query=new URLSearchParams({offset:String(offset),limit:'50'});if(state.issueSource)query.set('sourceId',state.issueSource);if(fixedMediaType)query.set('mediaType',fixedMediaType);
   const data=await api('/api/gallery/preparation/issues?'+query);
   if(!root||epoch!==active||sequence!==issuesSequence||!state.issuesOpen)return;
   if(!Array.isArray(data.items)||!Number.isFinite(data.total))throw new Error(tr('invalidScanResults'));
   state.issueItems=append?[...new Map([...state.issueItems,...data.items].map(item=>[item.id,item])).values()]:data.items;state.issueTotal=data.total;
  }catch(error){if(epoch===active&&sequence===issuesSequence&&error.name!=='AbortError')state.issueError=error.message;}
  finally{if(root&&epoch===active&&sequence===issuesSequence){state.issuesLoading=false;redraw();}}
 }
 function openIssues(sourceId=''){issuesSequence++;Object.assign(state,{manage:false,browse:false,issuesOpen:true,issuesLoading:false,issueSource:sourceId,issueItems:[],issueTotal:0,issueError:''});return loadIssues();}
 function toggleSelected(id){if(state.selectedIds.has(id))state.selectedIds.delete(id);else if(state.selectedIds.size<500)state.selectedIds.add(id);else toast(tr('selectionLimit'));redraw();}
 function comparisonItems(){if(!state.selectionMode||state.selected||state.selectedIds.size!==2)return[];const items=state.items.filter(item=>state.selectedIds.has(item.id));return items.length===2&&items.every(isStillImage)?items:[];}
 const selectedImagesOnly=()=>state.selectedIds.size>0&&[...state.selectedIds].every(id=>state.items.some(item=>item.id===id&&isStillImage(item)));
 function originalDownload(item){
  const video=isGalleryVideo(item),url=video?item?.videoUrl||item?.previewUrl:item?.previewUrl;
  return item&&!isGalleryAudio(item)&&item.availability==='available'&&url&&item.file?`<a class="button" data-g-download-${video?'video':'image'} href="${esc(url)}" download="${esc(item.file)}">${txt(video?'downloadVideo':'downloadImage')}</a>`:'';
 }
 function videoPreview(item,{detail=false,full=false}={}){
  const poster=item.thumbnailUrl||'',url=item.videoUrl||item.previewUrl||'';
  const key=JSON.stringify([full?'full':detail?'detail':'hover',url,poster,item.modified,item.size,getLocale()]);
  return '<span class="asset-video gallery-video '+(detail?'gallery-video-detail':'gallery-video-card')+(full?' gallery-video-full':'')+'" data-asset-video-holder data-asset-media-key="'+esc(key)+'" data-video-state="poster">'+
   '<span class="asset-video-placeholder">'+icon('play')+'<span>'+txt('video')+'</span></span>'+
   (poster?'<img class="asset-video-poster" src="'+esc(poster)+'" alt="" loading="'+(detail?'eager':'lazy')+'" decoding="async">':'')+
   '<video data-asset-video="'+(detail?'detail':'hover')+'" data-video-src="'+esc(url)+'" '+(poster?'poster="'+esc(poster)+'" ':'')+'preload="none" playsinline '+(detail?'controls aria-label="'+esc(item.file||tr('videoPreview'))+'"':'muted loop tabindex="-1" aria-hidden="true"')+'></video>'+
   (detail?'<button type="button" class="button asset-video-play" data-video-play>'+icon('play')+txt('playVideo')+'</button><span class="asset-video-error" role="status">'+txt('videoUnavailable')+'</span>':'')+'</span>';
 }
 // (2026-12-08) Images and Videos pick in a floating bar at the foot of the cards: before anything is picked it only says
 // how to pick; once something is, the count and what can be done with it. Select in the row above reads Done meanwhile,
 // so stopping has one button (and Esc).
 function floatingSelection(){
  const ko=getLocale()==='ko',count=state.selectedIds.size,still=fixedMediaType!=='video';
  if(!count)return '<div class="gallery-selection-bar gallery-pick-bar" data-empty role="toolbar" aria-label="'+txt('select')+'"><span class="gallery-pick-hint">'+(ko?'사진을 눌러 고르세요 · Shift로 이어서 고르기':'Click pictures to pick · Shift picks a run')+'</span><button type="button" class="gallery-select-link" data-g-action="select-loaded">'+txt('selectLoaded')+'</button></div>';
  const menu=(label,items,extra='')=>'<details class="gallery-select-menu"'+extra+'><summary class="button">'+label+'</summary><div class="gallery-select-menu-box">'+items+'</div></details>';
  const collections=state.collections.length?state.collections.map(c=>'<button type="button" data-g-action="batch-collection-to" data-value="'+esc(c.id)+'">'+esc(c.name)+'<small>'+c.count+'</small></button>').join(''):'<p>'+(ko?'아직 컬렉션이 없습니다.':'No collections yet.')+'</p>';
  const out=state.collections.map(c=>'<button type="button" data-g-action="batch-collection-from" data-value="'+esc(c.id)+'">'+esc(c.name)+'</button>').join('');
  const compare=still&&comparisonItems().length===2?btn(icon('flip-horizontal')+'<span>'+txt('compareSelected')+'</span>','compare-selected','','title="'+txt('compareSelected')+'"'):'';
  const more=btn(txt('unfavoriteSelected'),'batch-favorite','false')+(out?'<h4>'+(ko?'컬렉션에서 빼기':'Remove from collection')+'</h4>'+out:'')+(selectionMissing()?btn(ko?'없는 파일의 기록 삭제…':'Remove missing records…','batch-remove-records'):'')+(openStudio&&still&&count<=20&&selectedImagesOnly()?btn(txt('studioSelected'),'batch-studio'):'');
  const available=selectionAvailable();
  return '<div class="gallery-selection-bar gallery-pick-bar" role="toolbar" aria-label="'+txt('select')+'"><strong class="gallery-select-count"><b>'+count.toLocaleString(ko?'ko-KR':'en-US')+'</b>'+(ko?'개 선택':' selected')+'</strong><button type="button" class="gallery-select-link" data-g-action="select-loaded" title="'+txt('selectLoaded')+'">'+icon('copy-check')+'<span>'+txt('selectLoaded')+'</span></button><button type="button" class="gallery-select-link" data-g-action="clear-selection" title="'+txt('clearSelection')+'">'+icon('x')+'<span>'+txt('clearSelection')+'</span></button><span class="gallery-select-divider" aria-hidden="true"></span>'
   +compare+btn(icon('star')+'<span>'+(ko?'즐겨찾기':'Favorite')+'</span>','batch-favorite','true','title="'+(ko?'즐겨찾기':'Favorite')+'"')+menu(icon('layers')+'<span>'+(ko?'컬렉션':'Collection')+'</span>',collections,' title="'+(ko?'컬렉션에 넣기':'Add to collection')+'"')+(available?btn(icon('folder')+'<span>'+(ko?'이동':'Move')+'</span>','batch-move','','title="'+(ko?'이동':'Move')+'"')+btn(icon('trash-2')+'<span>'+(ko?'휴지통':'Delete')+'</span>','batch-delete','','data-asset-delete title="'+(ko?'휴지통':'Delete')+'"'):'')+menu(icon('menu'),more,' data-align="end" title="'+(ko?'더보기':'More')+'"')+'</div>';
 }
 function selectionBar(){if(!state.selectionMode)return'';if(fixedMediaType!=='audio')return floatingSelection();const ko=getLocale()==='ko',count=state.selectedIds.size,off=count?'':'disabled',still=!['video','audio'].includes(fixedMediaType);
  const menu=(label,items,extra='')=>`<details class="gallery-select-menu"${extra}><summary class="button">${label}</summary><div class="gallery-select-menu-box">${items}</div></details>`;
  const collections=state.collections.length?state.collections.map(c=>`<button type="button" data-g-action="batch-collection-to" data-value="${esc(c.id)}" ${off}>${esc(c.name)}<small>${c.count}</small></button>`).join(''):`<p>${ko?'아직 컬렉션이 없습니다.':'No collections yet.'}</p>`;
  const out=state.collections.map(c=>`<button type="button" data-g-action="batch-collection-from" data-value="${esc(c.id)}" ${off}>${esc(c.name)}</button>`).join('');
  const more=`${btn(txt('unfavoriteSelected'),'batch-favorite','false',off)}${out?`<h4>${ko?'컬렉션에서 빼기':'Remove from collection'}</h4>${out}`:''}${selectionMissing()?btn(ko?'없는 파일의 기록 삭제…':'Remove missing records…','batch-remove-records'):''}${openStudio&&still?btn(txt('studioSelected'),'batch-studio','',`${count&&count<=20&&selectedImagesOnly()?'':'disabled'} title="${txt('studioLimit')}"`):''}`;
  return `<div class="gallery-selection-bar" role="toolbar" aria-label="${txt('select')}"><button type="button" class="gallery-select-done" data-g-action="selection-mode" aria-pressed="true" aria-label="${ko?'선택 끝내기 (Esc)':'Stop selecting (Esc)'}" title="${ko?'선택 끝내기 (Esc)':'Stop selecting (Esc)'}">${icon('x')}</button><strong class="gallery-select-count"><b>${count}</b> ${ko?'개 선택됨':'selected'}</strong><button type="button" class="gallery-select-link" data-g-action="select-loaded">${txt('selectLoaded')}</button><button type="button" class="gallery-select-link" data-g-action="clear-selection" ${off}>${txt('clearSelection')}</button><span class="gallery-select-space"></span>${still?btn(txt('compareSelected'),'compare-selected','',`${comparisonItems().length===2?'':'disabled'} title="${txt('compareSelectionHelp')}"`):''}${btn(icon('star')+(ko?'즐겨찾기':'Favorite'),'batch-favorite','true',off)}${menu(ko?'컬렉션에 넣기':'Add to collection',collections,count?'':' data-off')}${btn(ko?'이동…':'Move…','batch-move','',selectionAvailable()?'':'disabled')}${btn(ko?'휴지통…':'Delete…','batch-delete','',`data-asset-delete ${selectionAvailable()?'':'disabled'}`)}<span class="gallery-select-divider" aria-hidden="true"></span>${menu(ko?'더보기':'More',more,' data-align="end"')}</div>`;}
 // (2026-12-08) The side list stands in groups a person can fold (Browse, Collections, Model type / Kind, Folders); which ones
 // are folded is kept. The folder group carries what the "Manage folders" button and the folder status card at the foot did.
 const RAIL_KEY='awiw.gallery.rail-shut';
 const railShut=(()=>{try{return new Set(JSON.parse(globalThis.localStorage?.getItem(RAIL_KEY)||'[]'));}catch{return new Set();}})();
 function railGroup(key,title,meta,body){const shut=railShut.has(key);return `<section class="gallery-rail-group" data-rail-group="${key}" data-shut="${shut}"><header class="gallery-rail-group-head"><button type="button" class="gallery-rail-toggle" data-g-action="rail-group" data-value="${key}" aria-expanded="${!shut}">${icon('chevron-down')}<span>${title}</span></button>${meta?`<span class="gallery-rail-meta">${meta}</span>`:''}</header><div class="gallery-rail-group-body"${shut?' hidden':''}>${body}</div></section>`;}
 // The count above the cards: the number, then its word, which narrow rows drop.
 const countMarkup=n=>{const full=countWord(n),num=n.toLocaleString(getLocale()==='ko'?'ko-KR':'en-US');return full.startsWith(num)?num+'<span class="gallery-shown-word">'+esc(full.slice(num.length))+'</span>':esc(full);};
 const libraryCount=()=>state.sources.reduce((n,source)=>n+Number(source.count||0),0);
 const countWord=n=>{const ko=getLocale()==='ko',kind=fixedMediaType||'mixed';return ko?`${n.toLocaleString('ko-KR')}${kind==='image'?'장':'개'}`:`${n.toLocaleString('en-US')} ${kind==='image'?'images':kind==='video'?'videos':kind==='audio'?'tracks':'items'}`;};
 // What narrows the list, shown as small chips in the search field; each one can be taken off there.
 function activeChips(){const ko=getLocale()==='ko',rows=[];
  if(state.modelFamily){const family=state.typeFacets?.families?.find(row=>row.value===state.modelFamily);rows.push(['modelFamily',ko?'모델':'Model',family?.value==='OTHER'?(ko?'미분류':'Unclassified'):family?.label||state.modelFamily]);}
  if(state.baseModel)rows.push(['baseModel',ko?'베이스':'Base',state.baseModel]);
  if(state.audioKind)rows.push(['audioKind',ko?'종류':'Kind',audioKindLabel(state.audioKind)]);
  if(state.format&&state.format!=='all')rows.push(['format',ko?'형식':'Format',state.format.toUpperCase()]);
  if(state.favorite)rows.push(['favorite','',txt('favorites')]);
  if(state.collectionId){const found=state.collections.find(c=>c.id===state.collectionId);rows.push(['collectionId',ko?'컬렉션':'Collection',found?.name||'']);}
  if(state.sourceId!=='all'){const source=state.sources.find(row=>row.id===state.sourceId);rows.push(['folder',ko?'폴더':'Folder',(state.folder&&state.folder!=='all'?state.folder.split(/[\\/]/).pop():source?.name)||'']);}
  for(const key of presenceFilterKeys)if(state[key])rows.push([key,txt(key+'Filter'),tr(key+'Filter-'+state[key])]);
  if(state.availability)rows.push(['availability',txt('fileStatusFilter'),tr(state.availability)]);
  if(state.tag)rows.push(['tag',txt('tagFilter'),state.tag]);
  for(const key of ['minWidth','minHeight'])if(state[key])rows.push([key,txt(key),state[key]]);
  return rows.map(([key,label,value])=>`<span class="gallery-chip">${label?`<em>${esc(label)}</em>`:''}${esc(value)}<button type="button" data-g-action="drop-chip" data-value="${key}" aria-label="${esc((ko?'빼기: ':'Remove: ')+(label?label+' ':'')+value)}">${icon('x')}</button></span>`).join('');}
 // The page's name in the shell header carries the library's size, and the search field sits right after it.
 function syncHeadline(){const doc=root?.ownerDocument||globalThis.document,crumb=doc?.getElementById?.('breadcrumb');if(!crumb||!fixedMediaType)return;
  const value=state.sourcesLoaded?libraryCount().toLocaleString(getLocale()==='ko'?'ko-KR':'en-US'):'';if(crumb.dataset.galleryCount!==value)crumb.dataset.galleryCount=value;
  const view=doc.defaultView,zoom=Number.parseFloat(view?.getComputedStyle?.(doc.documentElement)?.zoom)||1,end=Math.round((crumb.getBoundingClientRect?.().right||0)/zoom);
  if(end>0)doc.documentElement.style.setProperty('--gallery-title-end',end+'px');}
 function selectToggleLabel(){return state.selectionMode&&fixedMediaType!=='audio'?(getLocale()==='ko'?'선택 끝내기':'Done'):txt('select');}
 function syncControls(){if(!root)return;{const toggle=root.querySelector('.gallery-select-toggle');if(toggle){toggle.setAttribute('aria-pressed',String(state.selectionMode));const label=toggle.querySelector('span');if(label&&label.textContent!==selectToggleLabel())label.textContent=selectToggleLabel();}const filters=root.querySelector('[data-g-action="filters"]');if(filters)filters.setAttribute('aria-expanded',String(state.filtersOpen));}const chips=root.querySelector('[data-g-chips]'),next=activeChips();if(chips&&chips.innerHTML!==next)chips.innerHTML=next;
  const shown=root.querySelector('[data-g-shown]'),words=state.listLoaded?countMarkup(Number(state.total)||0):'';if(shown&&shown.innerHTML!==words)shown.innerHTML=words;syncHeadline();}
 function folderBranch(node,depth=0){
  const key=folderTreeKey(node.sourceId,node.path),expanded=state.expandedFolders.has(key),hasChildren=node.children.length>0;
  const selected=!state.favorite&&!state.collectionId&&state.sourceId===node.sourceId&&state.folder===(depth?node.path:'all');
  const childrenId='gallery-folder-children-'+enc(key);
  return `<li data-g-folder-node="${esc(key)}"><div class="gallery-folder-line" style="--folder-depth:${depth}">${hasChildren?`<button type="button" class="gallery-folder-toggle" data-g-action="toggle-folder" data-value="${esc(key)}" aria-expanded="${expanded}" aria-controls="${childrenId}" aria-label="${txt(expanded?'collapseFolder':'expandFolder',{path:node.fullPath})}">${icon(expanded?'chevron-down':'chevron-right')}</button>`:'<span class="gallery-folder-toggle-spacer" aria-hidden="true"></span>'}<button type="button" class="gallery-folder-select" data-asset-navigation-item data-g-action="${depth?'folder':'source'}" data-value="${esc(depth?key:node.sourceId)}" data-asset-move-source="${esc(node.sourceId)}" data-asset-move-path="${esc(node.path)}" aria-pressed="${selected}" title="${esc(node.fullPath)}">${icon('folder')}<span class="gallery-folder-name">${esc(node.name)}</span><small>${esc(node.count.toLocaleString(getLocale()))}</small></button></div>${hasChildren?`<ul id="${childrenId}" ${expanded?'':'hidden'}>${expanded?node.children.map(child=>folderBranch(child,depth+1)).join(''):''}</ul>`:''}</li>`;
 }
 function scope(){
  // (What the canvases and the other features made is seen in Library → Canvas, a space of its own. This rail is no longer shown
  // here; the listing can still be asked for one section — an address that names it keeps working.)
  const originNavigation=()=>{const found=state.origins;if(!found)return'';const works=(found.canvas?.works||[]).filter(work=>work.used+work.discarded>0),rows=[['set-studio','originSetStudio'],['film','originFilm'],['test','originTest'],['internal','originInternal'],['legacy','originLegacy']].filter(([key])=>Number(found.sections?.[key])>0);
    if(!works.length&&!rows.length)return'';const on=state.origin==='canvas',picked=state.originWork,count=picked?works.find(work=>work.id===picked):found.canvas;
    const canvas=works.length?`<button data-g-action="origin" data-value="canvas" class="gallery-scope-row" data-asset-navigation-item aria-pressed="${on&&!picked}"><span>${txt('originCanvas')}</span><span>${found.canvas.used}</span></button>${on?`<div class="gallery-origin-states" role="group" aria-label="${txt('originCanvas')}"><button data-g-action="origin-state" data-value="used" aria-pressed="${state.originState==='used'}">${txt('originUsed')} ${count?.used??0}</button><button data-g-action="origin-state" data-value="discarded" aria-pressed="${state.originState==='discarded'}">${txt('originDiscarded')} ${count?.discarded??0}</button></div><ul class="gallery-origin-works" aria-label="${txt('originCanvas')}">${works.map(work=>`<li><button data-g-action="origin-work" data-value="${esc(work.id)}" class="gallery-scope-row" data-asset-navigation-item aria-pressed="${picked===work.id}"><span>${esc(work.name||txt('originUnnamed'))}${work.trashed?` <small>${txt('originTrashed')}</small>`:''}</span><span>${state.originState==='discarded'?work.discarded:work.used}</span></button></li>`).join('')}</ul>`:''}`:'';
    return`<div class="gallery-rail-heading">${txt('originHeading')}</div>${canvas}${rows.map(([key,label])=>`<button data-g-action="origin" data-value="${key}" class="gallery-scope-row" data-asset-navigation-item aria-pressed="${state.origin===key}"><span>${txt(label)}</span><span>${found.sections[key]}</span></button>`).join('')}`;};
  const ko=getLocale()==='ko',watching=state.sources.filter(source=>source.watchEnabled).length;
  const browse=`<button data-g-action="all" class="gallery-scope-row" data-asset-navigation-item aria-pressed="${state.origin==='library'&&!state.favorite&&state.sourceId==='all'&&!state.collectionId&&!state.baseModel&&!state.modelFamily&&!state.metadata&&!state.workflow&&!state.audioKind}"><span>${icon('grid-2x2')}${txt('all')}</span><span>${libraryCount().toLocaleString(getLocale())}</span></button><button data-g-action="favorites" class="gallery-scope-row" data-asset-navigation-item aria-pressed="${state.favorite}"><span>${icon('star')}${txt('favorites')}</span><span>${state.favorites}</span></button>`;
  const collections=state.collections.map(c=>`<div class="gallery-collection-line"><button class="gallery-scope-row" data-asset-navigation-item data-g-action="collection" data-value="${esc(c.id)}" aria-pressed="${state.collectionId===c.id}"><span>${icon('layers')}${esc(c.name)}</span><span>${c.count}</span></button><button type="button" class="gallery-collection-delete" data-g-action="delete-collection" data-value="${esc(c.id)}" aria-label="${esc(txt('deleteCollection')+' · '+c.name)}" title="${esc(txt('deleteCollection'))}">${icon('trash-2')}</button></div>`).join('')||`<p class="gallery-section-note">${ko?'아직 컬렉션이 없습니다.':'No collections yet.'}</p>`;
  const newCollection=`<button type="button" class="gallery-rail-icon" data-g-action="new-collection" aria-label="${txt('newCollection')}" title="${txt('newCollection')}">${icon('plus')}</button>`;
  const kinds=fixedMediaType==='audio';
  const typeTools=kinds?'':`<button type="button" class="gallery-rail-icon gallery-type-refresh" data-g-action="refresh-types" aria-label="${ko?'모델 종류 새로고침':'Refresh model types'}" title="${ko?'모델 종류 새로고침':'Refresh model types'}" ${state.typeFacetsLoading?'disabled':''}>${icon('refresh-cw')}</button>`;
  const folderMeta=`<span class="gallery-watch" data-gallery-folder-badge data-state="${watching?'watching':'ready'}"><i aria-hidden="true"></i><span>${ko?`${state.sources.length}개${watching?` · ${watching}개 감시 중`:''}`:`${state.sources.length}${watching?` · ${watching} watched`:''}`}</span></span><button type="button" class="gallery-rail-icon" data-g-action="manage" aria-label="${txt('manage')}" title="${ko?'폴더 관리 — 폴더 추가, 감시, 다시 읽기':'Manage folders — add, watch, read again'}">${icon('settings-2')}</button>`;
  const folders=`${folderProgressControl()}${issuesButton()}<div class="gallery-folder-sort-row">${folderSort.render({escapeHtml:esc,label:getLocale()==='ko'?'정렬':'Sort'})}</div><ul class="gallery-folder-tree" aria-label="${txt('folders')}">${buildGalleryFolderTree(state.sources,state.folders,getLocale(),folderSort.value).map(node=>folderBranch(node)).join('')}</ul><button type="button" class="gallery-scope-row gallery-folder-add" data-g-action="manage"><span>${icon('plus')}${ko?'폴더 추가':'Add a folder'}</span></button>`;
  const content=`<div class="gallery-scope-content">${railGroup('browse',ko?'모아보기':'Browse','',browse)}${railGroup('collections',txt('collections'),newCollection,collections)}${railGroup('types',kinds?(ko?'종류':'Kind'):(ko?'모델 종류':'Model type'),typeTools,typeNavigation())}${railGroup('folders',txt('folders'),folderMeta,folders)}</div>`;
  return navigationPanel.render({id:'gallery-'+(fixedMediaType||'mixed')+'-navigation',label:tr('folders'),content,actions:'',className:'gallery-scope',icon,escapeHtml:esc});
 }
 function folderProgressControl(){return `<section class="gallery-folder-progress" data-gallery-folder-progress><button type="button" data-g-action="manage" aria-label="${getLocale()==='ko'?'폴더 상태 자세히 보기':'View folder status details'}"><strong data-gallery-folder-state>${txt('loading')}</strong><progress data-gallery-folder-meter hidden max="1"></progress><small data-gallery-folder-detail></small></button><button type="button" class="button" data-g-action="open-tasks" data-gallery-folder-tasks hidden>${txt('viewTasks')}</button></section>`;}
 function syncFolderProgress(){
  const node=root?.querySelector('[data-gallery-folder-progress]');if(!node)return;
  const ko=getLocale()==='ko',progress=state.sources.map(source=>sourceProgress(sharedSource(source))).filter(Boolean),busy=progress.some(item=>item.status==='running'),paused=progress.some(item=>item.status==='paused'),stages=['metadata','thumbnails','search','relations'];
  const failed=progress.reduce((sum,p)=>sum+stages.reduce((n,key)=>n+Number(p[key]?.failed||0),0),0),skipped=progress.reduce((sum,p)=>sum+stages.reduce((n,key)=>n+Number(p[key]?.skipped||0),0),0),errors=[...new Set(state.sources.flatMap(source=>[source.error,source.watchError,sourceProgress(sharedSource(source))?.error]).filter(Boolean))];
  const attention=!!(state.error||errors.length||failed||progress.some(item=>item.status==='error')||state.sources.some(source=>source.status==='error')),status=attention?(ko?'확인 필요':'Needs attention'):busy?(ko?'갱신 중':'Updating'):paused?(ko?'일시 정지':'Paused'):state.sources.some(source=>source.watchEnabled)?(ko?'감시 중':'Watching'):(ko?'준비됨':'Ready');
  const heading=state.sourcesLoaded?(ko?`폴더 ${state.sources.length}개 · ${status}`:`${state.sources.length} folders · ${status}`):tr('loading');
  const stage=stages.find(key=>progress.some(p=>Number(p[key]?.pending)>0));
  const detail=state.error||errors[0]||(failed?`${failed} ${ko?'실패':'failed'}${skipped?` · ${skipped} ${ko?'건너뜀':'skipped'}`:''}`:stage?`${t('assetProgress.'+stage)} ${progress.reduce((n,p)=>n+Number(p[stage]?.completed||0),0)} / ${progress.reduce((n,p)=>n+Number(p[stage]?.total||0),0)}`:busy?t('assetProgress.discovering'):skipped?`${skipped} ${ko?'건너뜀 · 폴더 상태에서 확인':'skipped · review folder status'}`:ko?'눌러서 폴더와 갱신 상태 확인':'Open folders and update details');
  const title=node.querySelector('[data-gallery-folder-state]'),help=node.querySelector('[data-gallery-folder-detail]'),meter=node.querySelector('progress'),tasks=node.querySelector('[data-gallery-folder-tasks]');
  if(title.textContent!==heading)title.textContent=heading;if(help.textContent!==detail)help.textContent=detail;
  node.dataset.state=attention?'attention':busy?'running':paused?'paused':'ready';node.hidden=!(attention||busy||paused);
  const badge=root.querySelector('[data-gallery-folder-badge]');if(badge){badge.dataset.state=attention?'attention':busy?'running':paused?'paused':state.sources.some(source=>source.watchEnabled)?'watching':'ready';badge.title=heading;}node.querySelector('button').title=heading+' · '+detail;help.setAttribute('role',attention?'alert':'status');tasks.hidden=!busy&&!paused;meter.hidden=!busy;
  if(busy){const total=progress.reduce((n,p)=>n+Number(stage?p[stage]?.total||0:p.total||0),0),done=progress.reduce((n,p)=>n+Number(stage?p[stage]?.completed||0:p.indexed||0),0);if(total>0){meter.max=total;meter.value=Math.min(done,total);}else meter.removeAttribute('value');}
 }
 function sourceAttentionNotice(){const attention=state.sources.filter(source=>{const p=sourceProgress(sharedSource(source));return source.error||source.watchError||source.status==='error'||p?.error||p?.status==='error'||['metadata','thumbnails','search','relations'].some(key=>p?.[key]?.failed);});return attention.length?`<button type="button" class="gallery-source-attention" data-g-action="manage" role="alert">${icon('circle-alert')}<span>${getLocale()==='ko'?`폴더 ${attention.length}개 확인 필요 · 폴더 상태 열기`:`${attention.length} folders need attention · Open folder status`}</span></button>`:'';}
 function typeNavigation(){
  if(fixedMediaType==='audio')return audioKindNavigation();
  const ko=getLocale()==='ko',facets=state.typeFacets,label=ko?'모델 종류':'Model type';
  const families=(facets?.families||[]).filter(family=>family.value!=='OTHER').sort((a,b)=>Number(b.count||0)-Number(a.count||0)),other=(facets?.families||[]).find(family=>family.value==='OTHER');
  const most=Math.max(1,...families.map(family=>Number(family.count||0))),picked=families.findIndex(family=>family.value===state.modelFamily);
  const shown=state.railModelsAll||picked>=8?families:families.slice(0,8);
  const branch=(family,share=true)=>{const unknown=family.value==='OTHER',name=unknown?(ko?'미분류':'Unclassified'):family.label||family.value,description=unknown?name:FAMILY_DESCRIPTIONS[family.value]||family.label||name;
   return `<li class="gallery-model-family${unknown?' gallery-model-unclassified':''}" data-gallery-family="${esc(family.value)}"><button type="button" class="gallery-model-select" data-asset-navigation-item data-g-action="model-family" data-value="${esc(family.value)}" aria-pressed="${state.modelFamily===family.value&&!state.baseModel}" title="${esc(description)}"><strong>${esc(name)}</strong><small>${Number(family.count||0).toLocaleString(getLocale())}</small>${share?`<span class="gallery-model-share" aria-hidden="true"><i style="width:${Math.max(2,Number(family.count||0)/most*100).toFixed(1)}%"></i></span>`:''}</button></li>`;};
  const rest=families.length>8&&picked<8?`<li><button type="button" class="gallery-model-more" data-g-action="rail-models">${state.railModelsAll?(ko?'접기':'Show fewer'):(ko?`${families.length-8}개 더 보기`:`${families.length-8} more`)}</button></li>`:'';
  return `<section class="gallery-scope-types" aria-label="${label}">${state.typeFacetsLoading&&!facets?`<p class="gallery-section-note" role="status">${txt('loading')}</p>`:''}${state.typeFacetsError?`<p class="gallery-section-note" role="alert">${esc(state.typeFacetsError)}</p>`:''}${facets?`<ul class="gallery-model-tree" aria-label="${label}">${shown.map(family=>branch(family)).join('')}${(state.railModelsAll||picked>=8||families.length<=8||state.modelFamily==='OTHER')&&other?branch(other,false):''}${rest}</ul>`:''}</section>`;
 }
 async function loadTypeFacets(force=false){
  if(state.typeFacetsLoading||!force&&state.typeFacetsAt&&Date.now()-state.typeFacetsAt<60000)return;
  const epoch=active;state.typeFacetsLoading=true;state.typeFacetsError='';redrawBackground();
  try{const data=await api(scopedPath('/api/gallery/facets'));if(root&&epoch===active){state.typeFacets={families:Array.isArray(data.families)?data.families:[],audioKinds:Array.isArray(data.audioKinds)?data.audioKinds:[]};state.typeFacetsAt=Date.now();}}
  catch(error){if(root&&epoch===active&&error.name!=='AbortError')state.typeFacetsError=error.message;}
  finally{if(root&&epoch===active){state.typeFacetsLoading=false;state.typeFacetsAt=Date.now();redrawBackground();}}
 }
 function audioPlayer(item,{compact=false,preload='none'}={}){
  const url=item.audioUrl||item.previewUrl||'',key=JSON.stringify(['audio',url,item.modified,item.size]);
  return `<div class="gallery-audio-player${compact?' is-compact':''}" data-asset-media-key="${esc(key)}"><audio controls ${compact?'hidden':''} preload="${preload==='metadata'?'metadata':'none'}" src="${esc(url)}" aria-label="${esc(item.file)}"></audio><small data-audio-error hidden role="status">${txt('audioUnavailable')}</small></div>`;
 }
 const audioKindOf=item=>item?.metadata?.voice?.settings?'voice':item?.metadata?.radio?.settings?'radio':item?.metadata?.music?.settings?'music':['music','voice','radio'].includes(item?.audioKind)?item.audioKind:'other';
 const audioKindLabel=kind=>(getLocale()==='ko'?{music:'음악',voice:'음성',radio:'라디오',other:'기타 오디오'}:{music:'Music',voice:'Voice',radio:'Radio',other:'Other audio'})[kind]||'';
 function syncAudioButtons(){const player=root?.querySelector('.gallery-audio-quick audio'),shown=state.quickId||state.items[0]?.id;for(const card of root?.querySelectorAll('.gallery-audio-card')||[]){const now=card.dataset.gCard===shown?'true':'false';if(card.dataset.current!==now)card.dataset.current=now;}for(const button of root?.querySelectorAll('[data-g-action="audio-play"]')||[]){const playing=!!player&&shown===button.dataset.value&&!player.paused&&!player.ended;button.closest('.gallery-audio-card')?.toggleAttribute('data-playing',playing);if(button.dataset.playing===String(playing))continue;button.dataset.playing=String(playing);button.innerHTML=icon(playing?'pause':'play');button.setAttribute('aria-label',(getLocale()==='ko'?(playing?'일시정지: ':'재생: '):(playing?'Pause: ':'Play: '))+(state.items.find(item=>item.id===button.dataset.value)?.file||''));}}
 function audioWaveform(item,detail=false){const ko=getLocale()==='ko',key=JSON.stringify([item.id,item.modified,item.size]);return `<div class="gallery-audio-waveform${detail?' is-detail':''}" data-audio-kind="${audioKindOf(item)}">${item.availability==='available'?`<canvas width="512" height="${detail?96:48}" data-audio-waveform="${esc(item.id)}" data-audio-waveform-key="${esc(key)}" data-waveform-state="pending" aria-label="${ko?'오디오 파형':'Audio waveform'}"></canvas>`:''}<span data-audio-waveform-help>${item.availability==='available'?(ko?'파형 준비 중':'Preparing waveform'):(ko?'파일 없음':'Missing file')}</span></div>`;}
 // The audio kinds sit in the side list the way Model type does for pictures
 // and videos; picking the chosen kind again goes back to every kind.
 function audioKindNavigation(){const ko=getLocale()==='ko',label=ko?'종류':'Kind',counts=state.typeFacets?.audioKinds||[];return `<section class="gallery-scope-types gallery-audio-kinds" aria-label="${label}"><ul class="gallery-model-tree" aria-label="${label}">${['music','voice','radio','other'].map(kind=>({kind,count:counts.find(row=>row.value===kind)?.count||0})).filter(row=>row.count||state.audioKind===row.kind||!counts.length&&row.kind!=='other').map(({kind,count})=>`<li><button type="button" class="gallery-model-select" data-asset-navigation-item data-g-action="audio-kind" data-value="${kind}" data-audio-kind="${kind}" aria-pressed="${state.audioKind===kind}"><strong><i aria-hidden="true"></i>${audioKindLabel(kind)}</strong>${counts.length?`<small>${count.toLocaleString(getLocale())}</small>`:''}</button></li>`).join('')}</ul></section>`;}
 function audioColumns(){return `<div class="gallery-audio-columns" aria-hidden="true"><span></span><span></span><span>${getLocale()==='ko'?'제목':'Title'}</span><span>${txt('duration')}</span><span>${txt('modified')}</span></div>`;}
 function audioCard(item){
  const selected=state.selectedIds.has(item.id),audio=item.audio||item.summary?.audio||{},kind=audioKindOf(item),creation=item.audioCreation||{},title=String(item.title||audio.title||'').trim()||item.name||item.file,description=creation.description||(creation.castCount?`${creation.castCount} ${getLocale()==='ko'?'배역':'roles'}`:creation.model||audio.artist||'—');
  return `<article class="gallery-card gallery-audio-card ${selected?'batch-selected':''} ${state.quickId===item.id?'selected':''}" data-g-card="${esc(item.id)}" data-audio-kind="${kind}" data-availability="${item.availability}" draggable="${item.availability==='available'}">${state.selectionMode?`<label class="gallery-select-box"><input type="checkbox" data-g-select-image="${esc(item.id)}" aria-label="${txt('select')} ${esc(item.file)}" ${selected?'checked':''}></label>`:''}<button type="button" class="gallery-audio-play" data-g-action="audio-play" data-value="${esc(item.id)}" aria-label="${esc((getLocale()==='ko'?'재생: ':'Play: ')+title)}" ${item.availability==='available'?'':'disabled'}>${icon('play')}</button>${audioWaveform(item)}<div class="gallery-audio-title-cell"><button type="button" class="gallery-audio-title" data-g-action="inspect" data-value="${esc(item.id)}" title="${esc(item.file)}">${esc(title)}</button><small title="${esc(item.file)}"><span class="gallery-audio-dot" aria-hidden="true"></span><span class="gallery-audio-kind-name">${audioKindLabel(kind)}</span>${esc(item.availability==='missing'?tr('missing'):description&&description!=='—'?description:item.file)}</small></div><span class="gallery-audio-duration">${esc(galleryVideoDuration(item.duration??audio.duration)||'—')}</span><time class="gallery-audio-modified" datetime="${esc(item.modified||'')}" title="${esc(item.modified?date(item.modified):'')}">${item.modified?esc(new Date(item.modified).toLocaleDateString(getLocale(),{month:'short',day:'numeric'})):'—'}</time></article>`;
 }
 function voiceRecipe(settings){return `<section class="gallery-audio-recipe"><h3>${txt('voiceRecipe')}</h3>${facts([[tr('radioModel'),settings.modelId||settings.model],[tr('radioLanguage'),settings.language],[tr('radioVoice'),settings.speaker||settings.voice],[tr('radioDirection'),settings.instruct||settings.instruction],[tr('radioSeed'),settings.seed]])}<pre>${esc(settings.text||'')}</pre></section>`;}
 function radioRecipe(settings){
  const cast=Array.isArray(settings.cast)?settings.cast:[],lines=Array.isArray(settings.lines)?settings.lines:[],names=new Map(cast.map(character=>[character.id,character.name||character.id])),background=settings.background;
  const dialogue=lines.map(line=>`${names.get(line.castId)||line.castId||tr('radioCharacter')}: ${line.text||''}\n${tr('radioPause',{seconds:line.pause??0})}`).join('\n\n');
  return `<section class="gallery-audio-recipe"><h3>${txt('radioRecipe')}</h3><p class="muted">${txt('radioReadOnly')}</p>${facts([[tr('radioModel'),settings.modelId||settings.model],[tr('radioLanguage'),settings.language],[tr('radioSeed'),settings.seed],[tr('formatLabel'),String(settings.format||'').toUpperCase()],[tr('radioSaveFolder'),settings.folder]])}<h4>${txt('radioCast')}</h4>${cast.map(character=>`<section><strong>${esc(character.name||character.id)}</strong>${facts([[tr('radioVoice'),character.speaker],[tr('radioDirection'),character.instruct]])}</section>`).join('')}<h4>${txt('radioDialogue')}</h4><pre>${esc(dialogue)}</pre>${background?`<h4>${txt('radioBackground')}</h4>${facts([[tr('filename'),background.filename||background.assetId],[tr('radioBackgroundLevel'),Number.isFinite(background.volumeDb)?`${background.volumeDb} dB`:''],[tr('radioBackgroundLoop'),tr(background.loop?'radioLoopEnabled':'radioLoopDisabled')]])}`:''}</section>`;
 }
 // A detail opened from a link draws before the list arrives; once the list is
 // read, Previous and Next learn where the open item sits in it.
 function syncDetailNav(){
  if(!root||!state.selected)return;const index=state.items.findIndex(item=>item.id===state.selected);
  for(const button of root.querySelectorAll('[data-asset-detail] :is([data-g-action="previous"],[data-g-action="next"])'))button.disabled=button.dataset.gAction==='previous'?index<=0:index<0||index>=state.items.length-1;
 }
 function audioInspection(){
  const d=state.detail,item=d||state.items.find(item=>item.id===state.selected),ko=getLocale()==='ko',index=state.items.findIndex(i=>i.id===state.selected),kind=audioKindOf(item);
  const metadata=d?.metadata||{},audio=metadata.audio||item?.audio||item?.summary?.audio||{},radioSettings=metadata.radio?.settings,voiceSettings=metadata.voice?.settings,musicSettings=radioSettings||voiceSettings?null:metadata.music?.settings;
  const menu=(label,contents,primary=false)=>contents?`<details class="asset-action-menu gas-menu${primary?' is-primary':''}"><summary>${esc(label)}${icon('chevron-down')}</summary><div class="asset-action-menu-content">${contents}</div></details>`:'';
  const available=d?.availability==='available';
  const send=d?(voiceSettings&&openVoice?btn(txt('openVoice'),'voice-tts'):'')+(radioSettings&&openRadio?btn(txt('openRadio'),'radio'):musicSettings&&openMusic?btn(txt('openMusic'),'music'):'')+(openMusicVideo&&available?btn(txt('createMusicVideo'),'create-music-video'):'')+(openVoice&&available?btn(txt('transcribeVoice'),'voice-stt'):''):'';
  const fileActions=d?(available?`<a class="button" href="${esc(d.audioUrl||d.previewUrl)}" download="${esc(d.file)}">${txt('downloadAudio')}</a>`:'')+(openWorkflow&&metadata.workflow?btn(txt('workflow'),'workflow'):openWorkflow&&metadata.promptGraph?btn(txt('promptGraph'),'graph'):'')+btn(txt('export'),'export')+(available?btn(ko?'이동…':'Move…','move-asset')+btn(ko?'삭제…':'Delete…','delete-asset','','data-asset-delete'):d.availability==='missing'?removeRecordButton():''):'';
  const favorite=d?`<button type="button" class="button gas-ghost gas-favorite" data-g-action="favorite" data-value="${esc(d.id)}" aria-pressed="${!!d.favorite}">${icon('star')}<span>${txt(d.favorite?'unfavorite':'favorite')}</span></button>`:'';
  const nav=`<button type="button" class="button gas-round" data-g-action="previous" data-value="" aria-label="${txt('previous')}" title="${txt('previous')}" ${index<=0?'disabled':''}>${icon('chevron-left')}</button><button type="button" class="button gas-round" data-g-action="next" data-value="" aria-label="${txt('next')}" title="${txt('next')}" ${index<0||index>=state.items.length-1?'disabled':''}>${icon('chevron-right')}</button>`;
  const collections=d?(state.collections.length?state.collections.map(c=>`<label class="gallery-check"><input type="checkbox" data-g-membership="${esc(c.id)}" ${(d.collections||[]).includes(c.id)?'checked':''}>${esc(c.name)}</label>`).join(''):`<p class="gas-note">${txt('noCollections')}</p>`):'';
  const subtitle=[audioKindLabel(kind),String(item?.format||'').toUpperCase(),audio.duration?galleryVideoDuration(audio.duration):'',item?.size?bytes(item.size):''].filter(Boolean).join(' · ');
  return renderAudioStage({item,detail:d,kind,id:state.selected,ko,esc,icon,bytes,date,collections,loading:state.detailLoading,error:state.detailError,title:String(d?.annotation?.title||item?.title||audio.title||'').trim()||item?.name||item?.file||tr('loading'),subtitle,
   tools:{rename:d?`<button type="button" class="gas-rename" data-g-action="audio-title" data-value="${esc(d.id)}">${d.annotation?.title?(ko?'이름 바꾸기':'Rename'):(ko?'이름 붙이기':'Give it a name')}</button>`:'',favorite,file:menu(ko?'파일':'File',fileActions),send:menu(ko?'보내기':'Send to',send,true),nav}});
 }
 function card(item){
  if(isGalleryAudio(item))return audioCard(item);
  const selected=state.selectedIds.has(item.id),summary=item.summary||{};
  const metadataStatus=item.metadataStatus||summary.metadataStatus;
  const metadata=['available','not_found','invalid','unsupported'].includes(metadataStatus)?metadataStatus:'not_read';
  const format=String(item.format||'').toUpperCase(),metadataDescription=tr('metadataBadgeHelp-'+metadata);
  const badges='<span class="gallery-card-badges">'+(format?'<span class="gallery-badge gallery-format-badge" title="'+txt('originalFormat',{format})+'">'+esc(format)+(item.hasWorkflow===true?'<span class="gallery-format-workflow"> · '+(getLocale()==='ko'?'워크플로':'Workflow')+'</span>':'')+'</span>':'')+'<span class="gallery-badge gallery-metadata-badge '+metadata+'" title="'+esc(metadataDescription)+'">'+txt('metadataBadge-'+metadata)+'</span></span>';
  const workflow=item.hasWorkflow===true?'available':item.hasPromptGraph===true?'graph':['invalid','unsupported'].includes(metadata)?metadata:item.hasWorkflow===false&&item.hasPromptGraph===false?'absent':'not_read';
  const workflowDescription=tr('workflowBadgeHelp-'+workflow);
  const duration=isGalleryVideo(item)?galleryVideoDuration(item.duration??summary.duration):'';
  const bottomBadges='<span class="gallery-card-bottom-badges">'+(item.availability!=='available'?'<span class="gallery-card-status">'+txt(item.availability)+'</span>':'')+(isGalleryVideo(item)?'<span class="gallery-badge gallery-video-badge" title="'+txt('videoHoverHint')+'">▶ '+(duration||txt('video'))+'</span>':'')+'<span class="gallery-badge gallery-workflow-badge '+workflow+'" title="'+esc(workflowDescription)+'">'+txt('workflowBadge-'+workflow)+'</span></span>';
  const width=summary.width||item.width,height=summary.height||item.height;
  const checkbox=state.selectionMode?'<label class="gallery-select-box"><input type="checkbox" data-g-select-image="'+esc(item.id)+'" aria-label="'+txt('select')+' '+esc(item.file)+'" '+(selected?'checked':'')+'></label>':'';
  const day=dayKeyOf(item);
  return '<article class="gallery-card '+(selected?'batch-selected ':'')+((state.selected||state.quickId)===item.id?'selected':'')+'" data-g-card="'+esc(item.id)+'" data-ratio="'+cardRatio(width,height).toFixed(3)+'" data-day="'+day+'" data-day-label="'+esc(dayLabelOf(day))+'" draggable="'+(item.availability==='available')+'">'+checkbox+
   '<button class="gallery-cover" data-g-action="quick-view" data-video-hover data-value="'+esc(item.id)+'" aria-label="'+esc([item.file,format,metadataDescription,workflowDescription].filter(Boolean).join(' · '))+'">'+(isGalleryVideo(item)?videoPreview(item):'<img src="'+esc(item.thumbnailUrl||item.previewUrl)+'" alt="" loading="lazy" decoding="async"><span class="gallery-image-error" hidden>'+txt('thumbnailUnavailable')+'</span>')+badges+bottomBadges+'</button>'+
   '<div class="gallery-card-caption"><button data-g-action="inspect" data-value="'+esc(item.id)+'" title="'+esc(item.file)+'">'+esc(item.file)+'</button><button class="gallery-favorite" data-g-action="favorite" data-value="'+esc(item.id)+'" aria-label="'+txt(item.favorite?'unfavorite':'favorite')+'" aria-pressed="'+item.favorite+'">'+icon('star')+'</button></div>'+
   '<div class="gallery-card-summary">'+(width&&height?'<span>'+esc(width)+' × '+esc(height)+'</span> ':'')+videoFacts(item).map(([label,value])=>'<span title="'+esc(label)+'">'+esc(value)+'</span>').join(' ')+
   (item.cacheState==='stale'?'<span class="asset-cache-state">'+txt('refreshingCache')+'</span>':item.cacheState==='pending'?'<span class="asset-cache-state">'+txt('preparingCache')+'</span>':'')+'</div></article>';
 }
 function searchCoverage(){
  const index=state.searchIndex;if(!index||(!index.total&&!index.partial&&!index.failed))return'';
  const count=value=>Math.max(0,Number(value)||0).toLocaleString(getLocale()==='ko'?'ko-KR':'en-US');
  const coverage=txt(index.total==null?'searchCoverageUnknown':'searchCoverage',{done:count(index.completed),total:count(index.total)});
  const running=state.sources.some(isSourceRunning),metadataPending=Math.max(0,Number(index.metadataPending)||0),metadataFailed=Math.max(0,Number(index.metadataFailed)||0),metadataWaiting=Math.max(0,metadataPending-metadataFailed);
  const paused=(index.pending>0||metadataPending>0)&&!running&&state.sources.some(source=>sourceProgress(source)?.status==='paused');
  const unavailable=!running&&!paused&&!index.pending&&(index.failed>0||metadataPending>0);
  const label=txt(unavailable?'searchAttention':index.partial?'searchPreparing':'searchReady');
  const help=index.partial?txt(paused?'searchPausedHelp':unavailable?'searchFailedHelp':'searchPartialHelp'):'';
  return `<div class="gallery-search-coverage" data-search-status="${index.failed||metadataFailed||unavailable?'attention':index.partial?'preparing':'ready'}"><span><strong>${label}</strong> · ${coverage}${index.failed?` · ${txt('searchFailed',{count:count(index.failed)})}`:''}</span>${metadataWaiting?`<small class="gallery-search-metadata">${txt('searchMetadataPending',{count:count(metadataWaiting)})}</small>`:''}${metadataFailed?`<small class="gallery-search-metadata">${txt('searchMetadataFailed',{count:count(metadataFailed)})}</small>`:''}${index.presencePending?`<small class="gallery-search-metadata">${txt('presencePreparing',{count:count(index.presencePending)})}</small>`:''}${help?`<small>${help}</small>`:''}</div>`;
 }
 const activeFilterCount=()=>filterKeys.filter(key=>state[key]).length;
 function updateFilterCount(){const count=root?.querySelector('[data-g-filter-count]');if(count){count.textContent=String(activeFilterCount());count.hidden=!activeFilterCount();}const applied=root?.querySelector('[data-g-filter-applied]');if(applied){const n=activeFilterCount(),ko=getLocale()==='ko';applied.textContent=n?(ko?'필터 '+n+'개 적용 중':n+' applied'):(ko?'모든 항목 보는 중':'Showing everything');}}
 // (2026-12-08) Filters open as a panel floating under their button instead of a form pushing the cards down. Each
 // choice is a row of chips (one picked), sizes and text sit at the end, and the foot says how many apply.
 function filters(){
  if(!state.filtersOpen)return '';
  const ko=getLocale()==='ko';
  const chips=(key,values,label)=>'<div class="gallery-filter-line"><span class="gallery-filter-name">'+txt(key+'Filter')+'</span><div class="gallery-filter-chips" role="radiogroup" aria-label="'+txt(key+'Filter')+'" title="'+txt(key+'FilterHelp')+'">'+values.map(value=>'<label class="gallery-filter-chip"><input type="radio" name="gallery-filter-'+key+'" data-g-select="'+key+'" value="'+value+'" '+((state[key]||'')===value?'checked':'')+'><span>'+esc(label(value))+'</span></label>').join('')+'</div></div>';
  const fileStatus=chips('availability',['','available','missing'],value=>tr(value||'presenceFilterAll')).replace(txt('availabilityFilter'),txt('fileStatusFilter')).replace('aria-label="'+txt('availabilityFilter')+'"','aria-label="'+txt('fileStatusFilter')+'"');
  const presence=fixedMediaType==='audio'?'':presenceFilterKeys.map(key=>chips(key,['','present','absent',...(key==='workflow'?['graph']:[]),'unknown'],value=>tr(value?key+'Filter-'+value:'presenceFilterAll'))).join('');
  const field=(key,label,attrs)=>'<label class="gallery-filter-field"><span>'+label+'</span><input '+attrs+' data-g-select="'+key+'" value="'+esc(state[key])+'"></label>';
  const text=fixedMediaType==='audio'?'':'<div class="gallery-filter-fields">'+field('tag',txt('tagFilter'),'type="text" maxlength="160" placeholder="'+txt('tagFilterPlaceholder')+'" title="'+txt('tagFilterHelp')+'"')+field('baseModel',txt('exactBaseModel'),'type="text" placeholder="'+txt('anyBaseModel')+'"')+'<div class="gallery-filter-size"><span>'+(ko?'최소 크기':'Minimum size')+'</span><div>'+['minWidth','minHeight'].map(key=>'<input type="number" min="1" step="1" inputmode="numeric" data-g-select="'+key+'" value="'+esc(state[key])+'" placeholder="'+(key==='minWidth'?(ko?'너비':'Width'):(ko?'높이':'Height'))+'" aria-label="'+txt(key)+'">').join('<i aria-hidden="true">×</i>')+'</div></div></div>';
  const applied=activeFilterCount();
  return '<div class="gallery-filters" id="gallery-advanced-filters" role="dialog" aria-label="'+txt('filters')+'">'+fileStatus+presence+text+'<footer class="gallery-filter-foot"><span data-g-filter-applied>'+(applied?(ko?'필터 '+applied+'개 적용 중':applied+' applied'):(ko?'모든 항목 보는 중':'Showing everything'))+'</span>'+btn(txt('clearFilters'),'clear-filters','',applied?'':'disabled')+'</footer></div>';
 }
 // The panel stands under the Filters button and keeps inside the list's width.
 function placeFilters(){
  const panel=root?.querySelector('.gallery-main>.gallery-filters'),button=root?.querySelector('[data-g-action="filters"]'),main=panel?.parentElement;
  if(!panel||!button||!main?.getBoundingClientRect)return;
  const b=button.getBoundingClientRect(),m=main.getBoundingClientRect();
  panel.style.top=Math.round(b.bottom-m.top+8)+'px';panel.style.left=Math.round(Math.max(12,Math.min(b.left-m.left,m.width-panel.offsetWidth-12)))+'px';
 }
 function closeFilters(){if(!state.filtersOpen)return;state.filtersOpen=false;root?.querySelector('.gallery-main>.gallery-filters')?.remove();root?.querySelector('[data-g-action="filters"]')?.setAttribute('aria-expanded','false');}

 function libraryHeader(){const preparing=state.sources.some(source=>isSourceRunning(source)||isSourceRunning(sharedSource(source))),progress=renderAssetProgress(state.sources,{actions:issuesButton(),localDismissed:progressSummary.isDismissed(state.sources),dismissLocalAction:btn(txt('closeScanSummary'),'dismiss-scan-summary'),localHelp:state.sources.some(source=>source.progress?.scanScope==='shared')?tr('sharedScanHelp'):''});return `<div class="gallery-library-header" ${state.selected||!progress?'hidden inert aria-hidden="true"':''}><div class="gallery-progress">${progress}</div>${preparing&&state.items.length?`<div class="asset-registration-help"><p>${txt('backgroundNavigationHelp')}</p>${btn(txt('viewTasks'),'open-tasks')}</div>`:''}</div>`;}
 function emptyLibrary(){
  if(state.error)return `<div class="gallery-empty" data-gallery-empty="error"><h2>${txt('libraryReadFailed')}</h2><p>${txt('libraryReadFailedHelp')}</p>${btn(txt('retry'),'retry')}</div>`;
  if(state.loading||!state.sourcesLoaded||!state.listLoaded)return `<div class="gallery-empty" data-gallery-empty="loading" role="status">${txt('loading')}</div>`;
  const filtered=Boolean(state.q||state.sourceId!=='all'||state.folder!=='all'||state.format!=='all'||state.favorite||state.collectionId||activeFilterCount()||!fixedMediaType&&state.mediaType!=='all');
  const preparing=state.sources.some(source=>isSourceRunning(source)||isSourceRunning(sharedSource(source)));
  if(filtered)return `<div class="gallery-empty" data-gallery-empty="filtered">${icon('search')}<h2>${txt('noResults')}</h2><p>${txt('noResultsHelp')}</p>${btn(txt('resetView'),'reset-view')}</div>`;
  if(preparing)return `<div class="gallery-empty" data-gallery-empty="scanning" role="status">${icon('rotate-ccw')}<h2>${txt('syncing')}</h2><p>${txt('syncingHelp')}</p><p>${txt('backgroundNavigationHelp')}</p><div class="asset-empty-actions">${btn(txt('viewTasks'),'open-tasks')}${btn(txt('exploreComposer'),'open-composer')}</div></div>`;
  return `<div class="gallery-empty" data-gallery-empty="${state.sources.length?'category':'first'}">${icon(fixedMediaType==='audio'?'music':fixedMediaType==='video'?'play':'image')}<h2>${txt(state.sources.length?'emptyCategory':'empty')}</h2><p>${txt('emptyHelp')}</p><p>${txt('readOnlyOriginals')}</p><div class="asset-empty-actions">${btn(txt('add'),'manage')}${btn(txt('registerLater'),'open-composer')}</div><p class="asset-empty-note">${txt('registerLaterHelp')}</p></div>`;
 }
 // (2026-12-08) Images and Videos have no bar under the cards: the count stands in the row above them, the next page
 // loads while scrolling (a quiet line says so at the end), and how far search is prepared shows beside the search
 // only while it is not ready. Deleting a collection moved onto its row in the side list.
 function listEnd(){return '<div class="gallery-list-end" data-g-list-end role="status">'+(state.items.length&&state.items.length<state.total?'<span></span>'+(getLocale()==='ko'?'더 불러오는 중':'Loading more'):'')+'</div>';}
 function searchStatus(){
  const coverage=searchCoverage();if(!coverage||/data-search-status="ready"/.test(coverage))return '';
  const label=coverage.match(/<strong>(.*?)<\/strong>/)?.[1]||'';
  return '<details class="asset-list-status gallery-search-status" data-g-list-status '+(state.listStatusOpen?'open':'')+'><summary>'+label+'</summary>'+coverage+'</details>';
 }
 function listFooter(){
  const coverage=searchCoverage();
  const label=coverage.match(/<strong>(.*?)<\/strong>/)?.[1]||txt('searchReady');
  const status=coverage?`<details class="asset-list-status" data-g-list-status ${state.listStatusOpen?'open':''}><summary>${label}</summary>${coverage}</details>`:state.searchIndex?'':`<span class="asset-list-status-note">${txt('notRead')}</span>`;
  return `<footer class="asset-list-footer"><div class="gallery-results"><span role="status" aria-live="polite">${txt('count',{count:state.total})}</span>${state.collectionId?btn(txt('deleteCollection'),'delete-collection',state.collectionId):''}</div>${status}<div class="gallery-more">${state.items.length<state.total?btn(txt(state.loading?'loading':'loadMore'),'more','',state.loading?'disabled':''):''}</div></footer>`;
 }
 function workspace(){return `<section class="gallery-main" data-asset-list-region="${fixedMediaType||'gallery'}">
  <div class="asset-browse-controls"><div class="gallery-toolbar asset-library-toolbar"><label class="search-field">${icon('search')}<span class="gallery-chips" data-g-chips>${activeChips()}</span><input type="search" data-g-search value="${esc(state.q)}" aria-label="${txt('search')}" placeholder="${txt('search')}" autocomplete="off"><kbd class="gallery-search-key" aria-hidden="true">/</kbd></label>${fixedMediaType==='audio'?'':searchStatus()}</div>
  <div class="gallery-filter-row asset-library-filters"><button type="button" class="button gallery-select-toggle" data-g-action="selection-mode" aria-pressed="${state.selectionMode}" title="${getLocale()==='ko'?'여러 개 고르기 · Ctrl·Shift를 누른 채 눌러도 됩니다':'Pick several · or Ctrl/Shift-click'}">${icon('copy-check')}<span>${selectToggleLabel()}</span></button>${fixedMediaType==='audio'?'':`<label class="gallery-zoom" title="${getLocale()==='ko'?'크기':'Size'}">${icon('square')}<input type="range" data-g-zoom min="${ROW_HEIGHT_MIN}" max="${ROW_HEIGHT_MAX}" step="2" value="${justified.rowHeight}" aria-label="${getLocale()==='ko'?'썸네일 크기':'Thumbnail size'}">${icon('square')}</label>`}${fixedMediaType?'':`<label><span class="asset-control-label">${txt('mediaType')}</span><select data-g-select="mediaType" aria-label="${txt('mediaType')}">${['all','image','video'].map(v=>option(v,tr({all:'allMedia',image:'onlyImages',video:'onlyVideos'}[v]),state.mediaType)).join('')}</select></label>`}<label><span class="asset-control-label">${txt('formatLabel')}</span><select data-g-select="format" aria-label="${txt('format')}">${option('all',tr('allFormats'),state.format)}${formats.map(v=>option(v,v.toUpperCase(),state.format)).join('')}</select></label><label><span class="asset-control-label">${txt('sortLabel')}</span><select data-g-select="sort" aria-label="${txt('sort')}">${['recent','oldest','name','largest'].map(v=>option(v,tr(v==='name'?((fixedMediaType||state.mediaType)==='audio'?'titleSort':['image','video'].includes(fixedMediaType||state.mediaType)?'filenameSort':'nameSort'):v),state.sort)).join('')}</select></label><button type="button" class="button asset-library-filter-toggle" data-g-action="filters" aria-expanded="${state.filtersOpen}" aria-controls="gallery-advanced-filters">${icon('sliders-horizontal')}<span>${txt('filters')}</span><span class="asset-filter-count" data-g-filter-count ${activeFilterCount()?'':'hidden'}>${activeFilterCount()}</span></button><span class="gallery-shown" data-g-shown>${state.listLoaded?countMarkup(Number(state.total)||0):''}</span>${fixedMediaType==='audio'?'':`<button type="button" class="button gallery-quick-reopen" data-g-action="quick-shut" aria-label="${getLocale()==='ko'?'빠른 보기 열기':'Show the quick preview'}" title="${getLocale()==='ko'?'빠른 보기 열기':'Show the quick preview'}">${icon('panel-right')}</button>`}</div>
  </div>${filters()}${notice(state.error)}${sourceAttentionNotice()}${selectionBar()}
  <div class="asset-library-scroll" tabindex="0" role="region" aria-label="${txt('images')}">${!state.items.length?emptyLibrary():`${fixedMediaType==='audio'?audioColumns():''}<div class="gallery-grid ${fixedMediaType==='audio'?'gallery-audio-grid':'justified'}">${state.items.map(card).join('')}</div>${fixedMediaType==='audio'?'':'<div class="gallery-days" aria-hidden="true"></div>'+listEnd()}`}</div>${toTopButton()}${fixedMediaType==='audio'?listFooter():''}</section>`;}
 function toTopButton(){const label=getLocale()==='ko'?'맨 위로':'Back to top';return '<button type="button" class="gallery-to-top" data-g-action="to-top" data-shown="'+topShown+'" aria-label="'+label+'" title="'+label+'"'+(topShown?'':' tabindex="-1" aria-hidden="true"')+'>'+icon('chevron-up')+'<span>'+label+'</span></button>';}
 function studioHeading(){const prefix=fixedMediaType==='video'?'videoStudio':fixedMediaType==='audio'?'audioStudio':'studio';return fixedMediaType?`<header class="studio-gallery-heading"><div><span class="studio-kicker">${txt(prefix+'Kicker')}</span><h1>${txt(prefix+'Title')}</h1></div><p>${txt(prefix+'Description')}</p></header>`:'';}
 function quickCloseButton(){return '<button type="button" class="button gallery-quick-close" data-g-action="quick-close" aria-label="'+txt('close')+'" title="'+txt('close')+'">'+icon('x')+'</button>';}
 function quickPreview(){
  // A track that a search or filter hides keeps playing in the music bar.
  const kept=fixedMediaType==='audio'&&state.quickId&&state.quickDetail?.id===state.quickId?state.quickDetail:null;
  const summary=state.items.find(item=>item.id===state.quickId)||kept||state.items[0],item=summary&&state.quickDetail?.id===summary.id?state.quickDetail:summary;
  const heading=getLocale()==='ko'?'빠른 보기':'Quick preview';
  if(!item)return `<aside class="gallery-quick" aria-label="${heading}"><header><span>${heading}</span></header><p class="gallery-section-note">${txt('emptyCategory')}</p></aside>`;
  const metadata=item.metadata||{},model=item.summary?.modelName||item.summary?.baseModel,available=item.availability==='available';
  const visual=isGalleryAudio(item)?audioPlayer(item):isGalleryVideo(item)?videoPreview(item,{detail:true}):`<img src="${esc(item.previewUrl||item.thumbnailUrl)}" alt="${esc(item.file)}" loading="lazy">`;
  const mediaKey=JSON.stringify([item.id,item.mediaType||'image',available,isGalleryAudio(item)?item.audioUrl||item.previewUrl:isGalleryVideo(item)?item.videoUrl||item.previewUrl:[item.previewUrl||item.thumbnailUrl,item.modified,item.size]]);
  if(isGalleryAudio(item))return audioQuickPreview(item,mediaKey);
  return quickPanel(item,mediaKey,visual,metadata,available);
 }
 // (2026-12-08) The quick preview takes on the picture's colour (a blurred copy of it behind everything, darkened so text
 // reads), shows the picture at its own shape, a line of facts, the prompt, the models and the settings, and keeps its
 // actions at its foot. Its head carries the place in the list, previous/next and the button that puts it away.
 function quickPanel(item,mediaKey,visual,metadata,available){
  const ko=getLocale()==='ko',index=state.items.findIndex(row=>row.id===item.id),video=isGalleryVideo(item),summary=item.summary||{};
  const width=item.width||summary.width,height=item.height||summary.height,ratio=cardRatio(width,height),loaded=state.quickDetail?.id===item.id;
  const when=item.modified?new Date(item.modified).toLocaleString(ko?'ko-KR':'en-US',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'}):'';
  const modelName=item.summary?.modelName||item.summary?.baseModel;const facts=[modelName&&!item.relations?.length?modelName:'',width&&height?width+' × '+height:'',String(item.format||'').toUpperCase(),bytes(item.size),...(video?videoFacts(item).map(([,value])=>value):[]),when].filter(Boolean);
  const workflow=item.hasWorkflow===true||summary.hasWorkflow===true;
  const params=(metadata.parameters||[]).filter(row=>row&&row.label&&!/^size$/i.test(row.label));
  const prompt=metadata.positive?'<section class="gallery-quick-sec"><h3>'+(ko?'프롬프트':'Prompt')+'</h3><p class="gallery-quick-prompt" data-g-quick-prompt>'+esc(metadata.positive)+'</p>'+(metadata.positive.length>300?'<button type="button" class="gallery-quick-more" data-g-quick-more>'+(ko?'전체 보기':'Show all')+'</button>':'')+(metadata.negative?'<p class="gallery-quick-negative"><b>'+(ko?'빼는 것':'Negative')+'</b> · '+esc(metadata.negative)+'</p>':'')+'</section>':'';
  const models=item.relations?.length?'<section class="gallery-quick-sec gallery-quick-relations"><h3>'+txt('models')+'</h3>'+item.relations.map(relation).join('')+'</section>':'';
  const settings=params.length?'<section class="gallery-quick-sec"><h3>'+(ko?'생성 설정':'Settings')+'</h3><dl class="gallery-quick-params">'+params.map(row=>'<div'+(/seed/i.test(row.label)?' class="wide"':'')+'><dt>'+esc(row.label)+'</dt><dd>'+esc(row.value)+'</dd></div>').join('')+'</dl></section>':'';
  const empty=loaded&&!metadata.positive&&!params.length?'<section class="gallery-quick-sec"><h3>'+(ko?'생성 정보':'Generation')+'</h3><p class="gallery-quick-empty">'+(video?(ko?'이 영상에는 저장된 생성 정보가 없어요. 편집이나 이어 붙이기로 만든 파일일 수 있어요.':'This video carries no generation data. It may come from an edit or a join.'):(ko?'이 파일에는 저장된 생성 정보가 없어요.':'This file carries no generation data.'))+'</p></section>':'';
  const square=(action,glyph,label,extra='')=>'<button type="button" class="button gallery-quick-icon" data-g-action="'+action+'" data-value="'+esc(item.id)+'" aria-label="'+esc(label)+'" title="'+esc(label)+'" '+extra+'>'+icon(glyph)+'</button>';
  const edit=available&&isStillImage(item)&&openImage||available&&video&&openVideoEdit?'<button type="button" class="button" data-g-action="quick-edit" data-value="'+esc(item.id)+'">'+icon('pencil')+(ko?'편집':'Edit')+'</button>':'';
  const make=available&&isStillImage(item)&&openVideo?'<button type="button" class="button" data-g-action="quick-video" data-value="'+esc(item.id)+'">'+icon('video')+(ko?'영상':'Video')+'</button>':'';
  return '<aside class="gallery-quick" data-g-quick-media="'+esc(mediaKey)+'" aria-label="'+(ko?'빠른 보기':'Quick preview')+'">'
   +'<div class="gallery-quick-tint" aria-hidden="true"><i style="background-image:url(&quot;'+esc(item.thumbnailUrl||item.previewUrl||'')+'&quot;)"></i></div>'
   +'<header><span>'+(ko?'빠른 보기':'Quick preview')+'</span><span class="gallery-quick-tools"><small>'+(index+1).toLocaleString(ko?'ko-KR':'en-US')+' / '+Number(state.total||0).toLocaleString(ko?'ko-KR':'en-US')+'</small>'
   +'<button type="button" class="gallery-quick-step" data-g-action="quick-prev" aria-label="'+txt('previous')+' (←)" title="'+txt('previous')+' (←)" '+(index<=0?'disabled':'')+'>'+icon('chevron-up')+'</button>'
   +'<button type="button" class="gallery-quick-step" data-g-action="quick-next" aria-label="'+txt('next')+' (→)" title="'+txt('next')+' (→)" '+(index<0||index>=state.items.length-1?'disabled':'')+'>'+icon('chevron-down')+'</button>'
   +'<button type="button" class="gallery-quick-step gallery-quick-shut" data-g-action="quick-shut" aria-label="'+(ko?'빠른 보기 접기':'Put the quick preview away')+'" title="'+(ko?'빠른 보기 접기':'Put the quick preview away')+'">'+icon('panel-right')+'</button>'+quickCloseButton()+'</span></header>'
   +'<div class="gallery-quick-scroll"><div class="gallery-quick-visual" style="--quick-ratio:'+ratio.toFixed(3)+'"><div class="gallery-quick-frame">'+visual+'<button type="button" class="gallery-quick-open" data-g-action="inspect" data-value="'+esc(item.id)+'">'+icon('scan')+(ko?'크게 보기':'Open large')+'</button></div></div>'
   +'<div class="gallery-quick-content"><h2 title="'+esc(item.file)+'">'+esc(item.file)+'</h2><p class="gallery-quick-path">'+esc([item.sourceName,item.folder].filter(Boolean).join(' › '))+'</p>'
   +'<p class="gallery-quick-facts">'+(workflow?'<span class="hi">'+(ko?'워크플로 있음':'Workflow')+'</span>':'')+facts.map(value=>'<span>'+esc(value)+'</span>').join('')+'</p>'
   +(state.quickLoading?'<p class="gallery-section-note" role="status">'+txt('loading')+'</p>':'')+(state.quickError?'<p class="gallery-section-note" role="alert">'+esc(state.quickError)+'</p>':'')
   +prompt+models+settings+empty+'</div></div>'
   +'<footer class="gallery-quick-foot"><button type="button" class="button primary" data-g-action="inspect" data-value="'+esc(item.id)+'">'+(ko?'자세히 열기':'Open details')+'</button>'+edit+make+square('favorite','star',txt(item.favorite?'unfavorite':'favorite'),'aria-pressed="'+!!item.favorite+'"')+'</footer></aside>';
 }
 // The music library plays through one bar under the list instead of a side
 // panel: the waveform is the seek bar, and browsing the list never stops it.
 function audioQuickPreview(item,mediaKey){
  const ko=getLocale()==='ko',kind=audioKindOf(item),metadata=item.metadata||{},audio=metadata.audio||item.audio||item.summary?.audio||{},available=item.availability==='available',index=state.items.findIndex(row=>row.id===item.id),recipe=kind==='voice'?metadata.voice?.settings:kind==='radio'?metadata.radio?.settings:metadata.music?.settings;
  const title=String(item.title||audio.title||'').trim()||item.name||item.file,duration=Number(item.duration??audio.duration)||0,waveKey=JSON.stringify([item.id,item.modified,item.size]);
  const send=(recipe?btn(ko?'설정 다시 열기':'Reopen settings','quick-audio-reuse',item.id):'')+(available&&openVoice?btn(txt('transcribeVoice'),'quick-audio-transcribe',item.id):'')+(available?`<a class="button" href="${esc(item.audioUrl||item.previewUrl)}" download="${esc(item.file)}">${ko?'다운로드':'Download'}</a>`:'');
  const round=(action,glyph,label,disabled)=>`<button type="button" class="button gab-round" data-g-action="${action}" data-value="${esc(item.id)}" aria-label="${esc(label)}" title="${esc(label)}" ${disabled?'disabled':''}>${icon(glyph)}</button>`;
  return `<aside class="gallery-quick gallery-audio-quick gallery-audio-bar" data-g-quick-media="${esc(mediaKey)}" data-audio-kind="${kind}" aria-label="${ko?'플레이어':'Player'}">
<header class="gab-now"><button type="button" class="gab-title" data-g-action="inspect" data-value="${esc(item.id)}" title="${esc((ko?'크게 보기: ':'Open: ')+item.file)}">${esc(title)}</button><small><span class="gab-dot" aria-hidden="true"></span>${esc([audioKindLabel(kind),String(item.format||'').toUpperCase(),state.total?(index+1)+' / '+state.total:''].filter(Boolean).join(' · '))}</small></header>
<div class="gas-player gab-player" data-asset-media-key="${esc('bar:'+mediaKey)}" data-audio-kind="${kind}" data-playing="false" style="--p:0"><button type="button" class="gas-play" data-g-action="stage-play" aria-label="${ko?'재생':'Play'}" ${available?'':'disabled'}><span class="gas-icon-play">${icon('play')}</span><span class="gas-icon-pause">${icon('pause')}</span></button><span class="gas-time"><span data-g-stage-now>0:00</span><span class="gas-time-total"> / ${galleryVideoDuration(duration)||'0:00'}</span></span><div class="gas-wave" data-g-stage-seek role="slider" tabindex="0" aria-label="${ko?'재생 위치':'Playback position'}" aria-valuemin="0" aria-valuemax="${Math.round(duration)}" aria-valuenow="0" aria-valuetext="0:00">${available?`<canvas width="1600" height="96" data-audio-waveform="${esc(item.id)}" data-audio-waveform-key="${esc(waveKey)}" data-waveform-state="pending" data-waveform-spacing="20" aria-hidden="true"></canvas>`:''}<span class="gas-head" aria-hidden="true"></span><span class="gas-wave-note" data-audio-waveform-help>${available?(ko?'파형 준비 중':'Preparing waveform'):txt('missing')}</span></div>${available?`<audio preload="metadata" src="${esc(item.audioUrl||item.previewUrl)}" aria-label="${esc(item.file)}"></audio>`:''}<small class="gas-error" data-audio-error hidden role="status">${txt('audioUnavailable')}</small></div>
<footer class="gallery-audio-quick-actions">${round('quick-audio-previous','chevron-left',txt('previous'),index<=0)}${round('quick-audio-next','chevron-right',txt('next'),index<0||index>=state.items.length-1)}<button type="button" class="button gab-ghost gab-favorite" data-g-action="quick-audio-favorite" data-value="${esc(item.id)}" aria-pressed="${!!item.favorite}" aria-label="${txt(item.favorite?'unfavorite':'favorite')}" title="${txt(item.favorite?'unfavorite':'favorite')}">${icon('star')}</button>${btn(ko?'크게 보기':'Open','inspect',item.id,'data-gab-open')}${send?`<details class="asset-action-menu gab-menu is-primary"><summary>${ko?'보내기':'Send to'}${icon('chevron-down')}</summary><div class="asset-action-menu-content">${send}</div></details>`:''}</footer>
</aside>`;
 }
 async function quickView(id,{reveal=true}={}){
  const item=state.items.find(row=>row.id===id);if(!item)return;
  if(reveal)state.quickOpen=true;
  if(id!==state.quickId)for(const audio of root?.querySelectorAll('audio')||[])if(audio.closest('[data-g-card]')?.dataset.gCard!==id)audio.pause();
  const own=++quickSequence,epoch=active;state.quickId=id;state.quickError='';state.quickLoading=true;state.quickDetail=null;redrawBackground();
  try{const detail=await api('/api/gallery/images/'+enc(id));if(root&&epoch===active&&own===quickSequence&&state.quickId===id)state.quickDetail=detail;}
  catch(error){if(root&&epoch===active&&own===quickSequence&&error.name!=='AbortError')state.quickError=error.message;}
  finally{if(root&&epoch===active&&own===quickSequence){state.quickLoading=false;patchQuickPreview();}}
 }
 function patchQuickPreview(){
  const current=root?.querySelector('.gallery-quick');if(!current)return;
  const markup=quickPreview();if(quickMarkup.get(current)===markup)return;
  const template=current.ownerDocument?.createElement('template');
  if(!template?.content){current.outerHTML=markup;videos.sync();audioWaveforms.sync();syncAudioButtons();syncFolderProgress();return;}
  template.innerHTML=markup;const next=template.content.firstElementChild;
  // Metadata and list counters can change while media plays. Never detach the
  // visual subtree for the same asset and source: native playback is DOM state.
  if(current.dataset.gQuickMedia&&current.dataset.gQuickMedia===next.dataset.gQuickMedia){
   for(const selector of ['header','.gallery-quick-content','.gallery-quick-foot','.gallery-audio-quick-actions']){
    const previous=current.querySelector(selector),replacement=next.querySelector(selector);
    if(previous&&replacement&&previous.outerHTML!==replacement.outerHTML)previous.replaceWith(replacement);
   }
   quickMarkup.set(current,markup);
  }else{
   const before=current.querySelector('.gallery-quick-tint'),after=next.querySelector('.gallery-quick-tint');
   if(before&&after){const layers=[...before.children].slice(-2);after.prepend(...layers);for(const layer of layers){layer.classList.add('leaving');setTimeout(()=>layer.remove(),800);}}
   current.replaceWith(next);quickMarkup.set(next,markup);}
  videos.sync();audioWaveforms.sync();syncAudioButtons();syncFolderProgress();
 }
 function render(){return `<div class="gallery-live${fixedMediaType?' studio-gallery':''}" data-library-media="${fixedMediaType||'mixed'}">${studioHeading()}${libraryHeader()}<div class="asset-browser gallery-browser" ${navigationPanel.layoutAttributes()} data-gallery-quick-open="${state.quickOpen}" data-gallery-quick-shut="${quickShut}" ${state.selected&&!docked()?'hidden inert aria-hidden="true"':''}${docked()?' data-gallery-docked="true"':''}>${scope()}${navigationPanel.renderResizeGap({id:'gallery-'+(fixedMediaType||'mixed')+'-navigation'})}${workspace()}${docked()?'<div class="gallery-dock">'+inspection()+'</div>':quickPreview()}</div>${state.selected&&!docked()?inspection():''}${state.manage?manageDialog():''}${state.manage&&state.browse?directoryDialog():''}${state.newCollection?collectionDialog():''}${state.preview?previewDialog():''}${state.comparison?comparisonDialog():''}${state.issuesOpen?issuesDialog():''}</div>`;}
 function promptBlock(label,key,value,actions=''){
  if(!value)return'';
  const ko=getLocale()==='ko',fold=docked()&&value.length>300;
  const body=fold?'<div class="gallery-prompt-body'+(state.promptOpen?' is-open':'')+'"><p>'+esc(value)+'</p></div><button type="button" class="gallery-prompt-more" data-g-action="prompt-more" aria-expanded="'+!!state.promptOpen+'">'+(state.promptOpen?(ko?'접기':'Show less'):(ko?'전체 보기':'Show all'))+'</button>':value.length>1200?`<div class="gallery-prompt-text"><p class="gallery-prompt-excerpt">${esc(value.slice(0,600).trimEnd())}…</p><details data-g-expansion="prompt-${key}"><summary><span class="gallery-prompt-expand">${txt('showFullPrompt')}</span><span class="gallery-prompt-collapse">${txt('showLessPrompt')}</span></summary><p>${esc(value)}</p></details></div>`:`<p>${esc(value)}</p>`;
  return `<section class="gallery-prompt"><div class="gallery-section-title"><h3>${txt(label)}</h3><div class="gallery-section-actions">${btn(txt('copy'),'copy',key)}${actions}</div></div>${body}</section>`;
 }
 function generationSettings(values,reuseAction='',expansion='parameters'){
  const parameters=galleryGenerationParameters(values),important=parameters.extra.filter(p=>/^(?:model|model name|checkpoint|recipe|size|resolution|frames|frame rate|duration|upscale(?:r)?|upscale factor)$/i.test(p.label)),extra=parameters.extra.filter(p=>!important.includes(p));
  const wide=important.filter(p=>String(p.value).length>32),settings=[...parameters.primary,...important.filter(p=>!wide.includes(p)),...wide];
  return (settings.length?'<section class="gallery-generation-settings"><div class="gallery-section-title"><h3>'+txt('generationSettings')+'</h3>'+reuseAction+'</div>'+facts(settings.map(p=>[p.label,p.value,wide.includes(p)]))+'</section>':'')+
   (extra.length?'<details class="gallery-disclosure" data-g-expansion="'+expansion+'"><summary>'+txt('additionalParameters',{count:extra.length})+'</summary>'+facts(extra.map(p=>[p.label,p.value]))+'</details>':'');
 }
 function generation(d,reuseAction=''){
  const {embedded:original,recorded}=galleryGenerationDisplay(d),annotation=d.annotation||{},hasEmbedded=!!(original.positive||original.negative||original.parameters?.length);
  const edits=['positive','negative'].some(key=>Object.hasOwn(annotation,key));
  const edit=btn(txt('editDetails'),'edit','',`title="${txt('edit')}"`),promptActions=(openPrompt&&original.positive?btn(txt('editPrompt'),'original-prompt'):'')+edit;
  const embeddedNote='<p class="gallery-section-note gallery-generation-note" title="'+txt('metadataFormatHelp')+'">'+(original.positive&&!original.negative?txt('noNegativePrompt')+' · ':'')+txt('embeddedSource',{source:galleryMetadataFormatLabel(original,tr)})+'</p>';
  return (hasEmbedded||!recorded?'<section class="gallery-generation" aria-label="'+txt('originalGeneration')+'">'+
   (original.positive?promptBlock('promptTitle','original-positive',original.positive,promptActions):'<div class="gallery-section-title"><h3>'+txt('originalGeneration')+'</h3>'+edit+'</div>')+promptBlock('negative','original-negative',original.negative)+
   embeddedNote+
   (original.status!=='available'?'<p class="muted">'+txt(original.status==='invalid'?'invalidMetadata':original.status==='unsupported'?'unsupported':'noMetadata')+'</p>':'')+
   generationSettings(original.parameters||[],recorded?'':reuseAction)+'</section>':'')+
   (recorded?'<section class="gallery-generation gallery-recorded-generation" aria-label="'+txt('recordedGeneration')+'"><div class="gallery-section-title"><h3>'+txt('recordedGeneration')+'</h3>'+(!hasEmbedded?edit:'')+'</div><p class="gallery-section-note">'+txt('recordedGenerationHelp')+'</p>'+promptBlock('promptTitle','recorded-positive',recorded.positive,openPrompt?btn(txt('editPrompt'),'recorded-prompt'):'')+promptBlock('negative','recorded-negative',recorded.negative)+generationSettings(recorded.parameters,reuseAction,'recorded-parameters')+'</section>':'')+
   (edits?'<section class="gallery-local-overrides"><h3>'+txt('localEdit')+'</h3><p class="gallery-section-note">'+txt('localPromptHelp')+'</p>'+promptBlock('positive','positive',d.metadata.positive)+promptBlock('negative','negative',d.metadata.negative)+'</section>':'')+
   (annotation.notes?promptBlock('notes','notes',annotation.notes):'');
 }
 function previewImage(item,{hero=false}={}){
  if(isGalleryVideo(item))return'';
  const original=item?.previewUrl||'',thumbnail=item?.thumbnailUrl||original;
  return thumbnail?'<img '+(hero?'data-asset-image ':'')+'src="'+esc(thumbnail)+'" data-g-preview-asset="'+esc(item.id)+'" data-g-preview-thumbnail="'+esc(thumbnail)+'" data-g-preview-original="'+esc(original)+'" data-g-preview-revision="'+esc(JSON.stringify([item.modified||'',item.size||0]))+'" alt="'+esc(item.file||'')+'" decoding="async">':'';
 }
 function originalFields(){
  const value=state.detail?.originalMetadata?.raw||null;
  if(value!==rawValue||!rawText){rawValue=value;rawText=JSON.stringify(value||{},null,2);}
  return rawText;
 }
 function toggleRawFields(event){
  if(event.target.hasAttribute?.('data-g-list-status')&&root?.contains(event.target)){state.listStatusOpen=event.target.open;return;}
  const node=event.target;if(node.dataset?.gExpansion!=='raw'||!root?.contains(node)||!state.detail)return;
  rawOpen=node.open;if(rawOpen){const content=node.querySelector('[data-g-raw-content]');if(content)content.textContent=originalFields();}
 }
 function hasMetadataWorkflow(detail){
  const metadata=detail?.metadata,original=detail?.originalMetadata||metadata;
  return !!detail&&isStillImage(detail)&&!metadata?.workflow&&!metadata?.promptGraph&&
   !!(metadata?.positive||metadata?.negative||original?.parameters?.length||(detail.generationReferences||original?.references)?.length);
 }
 function metadataWorkflowModels(detail){
  return [...new Set((detail?.relations||[]).map(relation=>relatedModelTarget(relation).local?.id).filter(Boolean))]
   .map(id=>relationModels.get(id)).filter(Boolean);
 }
 function reusableVideoGeneration(detail){
  const generation=detail?.videoGeneration,settings=generation?.settings;
  return detail?.availability==='available'&&isGalleryVideo(detail)&&generation?.kind!=='video-edit'&&settings&&typeof settings==='object'&&!Array.isArray(settings)&&Object.keys(settings).length?generation:null;
 }
 function reusableImageSettings(detail){
  return detail?.availability==='available'&&isStillImage(detail)
   ?imageGenerationSettings(detail.metadata?.workflow?.extra?.awiw_composer):null;
 }
 function musicVideoWorkId(detail){
  const id=detail?.musicVideo?.workId;
  return detail?.availability==='available'&&isGalleryVideo(detail)&&typeof id==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(id)?id:'';
 }
 function dockFold(key,label,hint,body){return '<details class="gallery-dock-fold" data-g-expansion="dock-'+key+'"><summary><span>'+esc(label)+'</span>'+(hint?'<small>'+esc(hint)+'</small>':'')+'</summary><div class="gallery-dock-fold-body">'+body+'</div></details>';}
 function inspection(){
  if(isGalleryAudio(state.detail||state.items.find(item=>item.id===state.selected)))return audioInspection();
  const dock=docked(),d=state.detail,m=d?.metadata,index=state.items.findIndex(i=>i.id===state.selected),item=d||state.items[index];
   const authorActions=(openImage&&d?.availability==='available'&&!isGalleryVideo(d)?btn(getLocale()==='ko'?'이미지 편집':'Edit image','edit-image'):'')+(openImageSettings&&reusableImageSettings(d)?btn(txt('useImageSettings'),'create-image-settings'):'')+(openVideo&&d?.availability==='available'&&!isGalleryVideo(d)?btn(getLocale()==='ko'?'영상으로 만들기':'Create video','create-video'):'')+(openVideoSettings&&reusableVideoGeneration(d)?btn(txt('createVideoSettings'),'create-video-settings'):'')+(openVideoEdit&&d?.availability==='available'&&isGalleryVideo(d)?btn(getLocale()==='ko'?'영상 편집':'Edit video','edit-video'):'')+(sendVideo&&d?.availability==='available'&&isGalleryVideo(d)?btn(getLocale()==='ko'?'영상 열기':'Open video','send-video'):'')+(openMotion&&d?.availability==='available'?btn(getLocale()==='ko'?'동작 따라하기':'Follow a movement','motion','',`title="${getLocale()==='ko'?(isGalleryVideo(d)?'이 영상의 동작을 사진 속 인물이 따라 하게 합니다':'이 사진 속 인물이 영상의 동작을 따라 하게 합니다'):(isGalleryVideo(d)?'Have a person in a picture follow this movement':'Have the person in this picture follow a movement')}"`):'')+(openPromptReference&&canAnalyzeImage(d)?btn(txt('analyzeImage'),'analyze-image','',`title="${txt('analyzeImageHelp')}"`):'')+(openPrompt&&(m?.positive||m?.negative)?btn(txt('editPrompt'),'prompt'):'')+(openWorkflow&&m?.workflow?btn(txt('workflow'),'workflow'):'')+(openWorkflow&&m?.promptGraph?btn(txt('promptGraph'),'graph'):'')+(openMetadataWorkflow&&hasMetadataWorkflow(d)?btn(txt('metadataWorkflow'),'metadata-workflow','',`title="${txt('metadataWorkflowHelp')}"`):'')+(openStudio&&!isGalleryVideo(item)?btn(txt('studio'),'studio'):'');
  const musicVideoAction=openMusicVideoWork&&musicVideoWorkId(d)?btn(txt('openMusicVideoWork'),'music-video-work'):'';
  const menu=(label,contents,primary=false)=>`<details class="asset-action-menu${primary?' is-primary':''}"><summary>${esc(label)}${icon('chevron-down')}</summary><div class="asset-action-menu-content">${contents}</div></details>`;
  const fileActions=d?originalDownload(d)+btn(txt('export'),'export')+(!isGalleryVideo(item)?btn(txt('cleanCopy'),'clean-copy','', 'title="'+txt('cleanCopyHelp')+'"'):'')+(d.availability==='available'?btn(getLocale()==='ko'?'이동…':'Move…','move-asset')+btn(getLocale()==='ko'?'삭제…':'Delete…','delete-asset','','data-asset-delete'):d.availability==='missing'?removeRecordButton():''):'';
  const toolbar=d?'<div class="gallery-actions gallery-detail-tools">'+(authorActions||musicVideoAction?'<div class="asset-detail-tool-group">'+menu(getLocale()==='ko'?'만들기로 보내기':'Send to Create',authorActions+musicVideoAction,true)+'</div>':'')+'<div class="asset-detail-tool-group">'+btn(txt('preview'),'preview')+btn(icon('star')+txt(d.favorite?'unfavorite':'favorite'),'favorite',d.id,'aria-pressed="'+d.favorite+'"')+'</div><div class="asset-detail-tool-group asset-detail-tool-exports">'+menu(getLocale()==='ko'?'파일':'File',fileActions)+'</div></div>':'';
  const glowUrl=dock?(item?.thumbnailUrl||(!isGalleryVideo(item)&&item?.previewUrl)||''):'';
  const visual='<div class="gallery-visual">'+(glowUrl?'<div class="gallery-stage-glow" aria-hidden="true" style="background-image:url(&quot;'+esc(glowUrl)+'&quot;)"></div>':'')+'<div class="gallery-hero "'+(dock&&item?.width&&item?.height?' style="--hero-w:'+Number(item.width)+';--hero-h:'+Number(item.height)+'"':'')+'>'+
   (isGalleryVideo(item)?videoPreview(item,{detail:true}):item?.thumbnailUrl||item?.previewUrl?'<button data-g-action="preview" aria-label="'+txt('preview')+'" '+(!d?'disabled':'')+'>'+previewImage(item,{hero:true})+'<span class="gallery-image-error" hidden>'+txt('errorImage')+'</span></button>':'<p class="gallery-image-error">'+txt('loading')+'</p>')+'</div>'+
   (d&&dock?(d.availability!=='available'?'<p class="gallery-visual-status">'+esc(tr(d.availability))+'</p>':''):d?facts([[tr('dimensions'),d.width&&d.height?d.width+' × '+d.height:''],[tr('size'),bytes(d.size)],[tr('duration'),isGalleryVideo(d)?galleryVideoDuration(d.duration??d.summary?.duration):''],...videoFacts(d),[tr('metadataSource'),galleryMetadataFormatLabel(d.originalMetadata||m,tr)],[tr('status'),tr(d.availability)]]):'')+'</div>';
  const detailTabs=[['generation',getLocale()==='ko'?'생성 정보':'Generation'],['raw',tr('metadataTab')],['file',getLocale()==='ko'?'파일 · 경로':'File · path'],['tags',tr('tagsTab')]];
  const collections='<details class="gallery-disclosure" data-g-expansion="collections"><summary>'+txt('addCollection')+'</summary>'+(state.collections.length?state.collections.map(c=>'<label class="gallery-check"><input type="checkbox" data-g-membership="'+esc(c.id)+'" '+((d?.collections||[]).includes(c.id)?'checked':'')+'>'+esc(c.name)+'</label>').join(''):'<p>'+txt('noCollections')+'</p>')+'</details>';
  const panels=d?{
   generation:(state.edit?editor(d):generation(d,openVideoSettings&&reusableVideoGeneration(d)?btn(txt('createVideoSettings'),'create-video-settings'):openImageSettings&&reusableImageSettings(d)?btn(txt('useImageSettings'),'create-image-settings'):''))+renderGalleryPostprocessing(d,{escapeHtml:esc}),
   tags:tags.render(d)+collections,
   file:'<section class="gallery-file-details"><h3>'+txt('file')+'</h3>'+facts([[tr('filename'),d.file],[tr('source'),d.sourceName],[tr('modified'),date(d.modified)],[tr('fullPath'),d.path]])+'</section>',
   raw:'<details class="gallery-disclosure" data-g-expansion="raw" '+(rawOpen?'open':'')+'><summary>'+txt('raw')+'</summary><pre class="gallery-raw-panel" data-g-raw-content>'+(rawOpen?esc(originalFields()):'')+'</pre></details>'
  }:{};
  const contentHeader=dock?'':'<nav class="gallery-detail-tabs" aria-label="'+(getLocale()==='ko'?'자산 정보':'Asset information')+'">'+detailTabs.map(([value,label])=>btn(esc(label),'detail-tab',value,'aria-pressed="'+(state.detailTab===value)+'"')).join('')+'</nav>';
  const content='<div class="gallery-inspector-content"><div class="gallery-detail-tab-panel">'+(dock?['generation','file','tags','raw'].filter(value=>panels[value]).map(value=>[value,value==='file'?dockFold('file',getLocale()==='ko'?'파일 · 경로':'File · path',d.file,panels.file):value==='tags'?dockFold('tags',tr('tagsTab'),(d.annotation?.tags||[]).length?String((d.annotation.tags||[]).length):'',panels.tags):panels[value]]):Object.entries(panels)).map(([value,panel])=>'<section data-gallery-detail-tab="'+value+'"'+(dock?(value==='generation'?'':' class="gallery-dock-tile"'):state.detailTab===value?'':' hidden')+'>'+panel+'</section>').join('')+'</div></div>';
  const related=d?'<section class="gallery-relations" aria-label="'+txt('models')+'"><div class="gallery-section-title"><h3 title="'+txt('usedModelsHelp')+'">'+txt('models')+'</h3>'+((d.generationReferences||m.references||[]).some(hasLookupIdentity)?btn(txt(state.busy?'resolving':'resolve'),'resolve','',state.busy||state.edit?'disabled':''):'')+'</div>'+
   (state.filenameLookupError?'<p class="notice warning" role="alert">'+esc(state.filenameLookupError)+'</p>'+btn(txt('retryFilenameLookup'),'retry-model-lookup'):'')+
   ((d.relations||[]).length?'<div class="asset-related-list gallery-related-models">'+relationGroups(d.relations)+'</div>':'<p class="asset-related-note">'+txt('noReferences')+'</p>')+'</section>':'';
  return renderAssetDetail({type:isGalleryVideo(item)?'video':'image',id:state.selected,title:item?.file||tr('loading'),subtitle:dock?[item?.width&&item?.height?item.width+' × '+item.height:'',String(item?.format||'').toUpperCase(),item?.size?bytes(item.size):'',isGalleryVideo(item)?galleryVideoDuration(item.duration??item.summary?.duration):''].filter(Boolean).join(' · '):tr(isGalleryVideo(item)?'videoInspection':'inspection'),visual,content,contentHeader,related,toolbar,
   actions:btn(dock?icon('chevron-left'):'←','previous','', 'aria-label="'+txt('previous')+'" title="'+txt('previous')+'" '+(index<=0?'disabled':''))+btn(dock?icon('chevron-right'):'→','next','', 'aria-label="'+txt('next')+'" title="'+txt('next')+'" '+(index<0||index>=state.items.length-1?'disabled':'')),loading:state.detailLoading,error:state.detailError});
 }
 // Models are grouped by what they are: base model, LoRAs, then the rest.
 const relationKind=ref=>{const kind=String(ref?.kind||'').toLowerCase();return /lora|lycoris|locon/.test(kind)?'lora':/^(?:checkpoint|diffusion|unet|model|)$/.test(kind)?'base':'other';};
 function relationKindLabel(ref){const kind=String(ref?.kind||'').toLowerCase(),ko=getLocale()==='ko';return({checkpoint:ko?'체크포인트':'Checkpoint',diffusion:ko?'디퓨전':'Diffusion',unet:ko?'디퓨전':'Diffusion',lora:'LoRA',lycoris:'LyCORIS',locon:'LoCon',vae:'VAE',clip:ko?'텍스트 인코더':'Text encoder',embedding:ko?'임베딩':'Embedding',upscale:ko?'업스케일':'Upscaler',controlnet:'ControlNet'})[kind]||kind;}
 function relationGroups(list){
  const ko=getLocale()==='ko',rows=list.map((r,index)=>[r,index]);
  return [['base',ko?'기본 모델':'Base model'],['lora','LoRA'],['other',ko?'그 밖의 모델':'Other models']].map(([key,label])=>{const part=rows.filter(([r])=>relationKind(r.reference)===key);return part.length?'<div class="gallery-relation-group" data-relation-kind="'+key+'"><h4>'+esc(label)+'<span>'+part.length+'</span></h4>'+part.map(([r,index])=>relation(r,index)).join('')+'</div>':'';}).join('');
 }
 function relation(r,index){
  const ref=r.reference||{},remote=r.remote,link=relatedModelTarget(r),model=link.local?relationModels.get(link.local.id):null;
  const title=model?.metadataSummary?.title||model?.displayName||remote?.name||link.local?.name||ref.name||tr('referencedModel');
  const preview=model?.hasPreview?'/api/models/'+enc(model.id)+'/preview'+(model.previewRevision?'?v='+enc(model.previewRevision):''):relatedPreviewUrl(model?.remotePreview)||relatedPreviewUrl(remote?.previewUrl);
  const lookup=r.filenameLookup,lookupLabel=({'idle':'filenameLookupPending','queued':'filenameLookupPending','searching':'filenameLookupSearching','not-found':'filenameLookupNotFound','ambiguous':'filenameLookupAmbiguous','incomplete':'filenameLookupIncomplete','error':'filenameLookupError'})[lookup?.status];
  const status=r.userLink?tr(link.local?'relatedLinkedOwned':'relatedUserLinked'):tr(link.local?.basis==='filename'?'relatedOwnedFilename':!link.local&&!remote&&lookupLabel?lookupLabel:r.error&&!link.local?'relatedLookupError':remote?.basis==='filename'?'relatedRemoteFilename':{'local':'relatedOwned','review':'relatedReview','remote':'relatedRemote','unresolved':'relatedUnknown'}[link.state]);
  const choices=link.state==='review'?'<details class="asset-related-choices" data-g-expansion="relation-'+index+'"><summary>'+txt('relatedCandidates',{count:link.candidates.length})+'</summary>'+link.candidates.map(c=>openModel?'<button type="button" data-g-action="model" data-value="'+esc(c.id)+'" aria-label="'+txt('viewCandidate')+': '+esc(c.name)+'">'+esc(c.name)+'<small>'+txt('viewCandidate')+'</small></button>':'<p>'+esc(c.name)+'</p>').join('')+'</details>':'';
  const lookupBusy=['queued','searching'].includes(lookup?.status),retryLookup=!link.local&&!remote&&['not-found','incomplete','error'].includes(lookup?.status);
  const tools='<div class="gallery-relation-actions">'+(!link.local&&link.remoteVersion&&openModel?btn(txt('modelDetailsDownload'),'model','civitai:'+link.remoteVersion):'')+(r.canLink&&r.referenceKey&&(!link.local||r.userLink)?btn(txt(r.userLink?'changeModelLink':'searchModelName'),'find-model',r.referenceKey,state.linkBusy?'disabled':''):'')+(r.userLink?btn(txt('unlinkModel'),'unlink-model',r.referenceKey,state.linkBusy?'disabled':''):'')+(retryLookup?btn(txt('retryFilenameLookup'),'retry-model-lookup','',lookupBusy?'disabled':''):'')+'</div>';
  const file=String(ref.name||'').split(/[\\/]/).pop().replace(/\.(?:safetensors|ckpt|pt|pth|bin|gguf)$/i,'');
  return renderRelatedAssetCard({title,subtitle:file&&file!==title?file:'',tag:relationKindLabel(ref),tagKind:relationKind(ref),preview,status,state:link.state,className:'gallery-relation',actionAttributes:openModel&&link.target?'data-g-action="model" data-value="'+esc(link.target)+'"':'',actionLabel:tr('viewModel')+': '+title,extra:choices+(lookup?.error?'<p class="gallery-section-note">'+esc(lookup.error)+'</p>':'')+tools,icon});
 }
 async function loadRelationModels(detail){
  const ids=[...new Set((detail?.relations||[]).map(r=>relatedModelTarget(r).local?.id).filter(Boolean))],epoch=active,selected=detail?.id;
  let cursor=0,changed=false;
  await Promise.all(Array.from({length:Math.min(ids.length,3)},async()=>{
   while(cursor<ids.length){const id=ids[cursor++];if(relationModels.has(id))continue;
    let pending=relationRequests.get(id);
    if(!pending){pending=api('/api/models/'+enc(id)).then(model=>{if(model?.id===id&&epoch===active){if(relationModels.size>=100)relationModels.delete(relationModels.keys().next().value);relationModels.set(id,model);}}).catch(()=>{}).finally(()=>{if(relationRequests.get(id)===pending)relationRequests.delete(id);});relationRequests.set(id,pending);}
    await pending;changed=true;if(epoch!==active||state.selected!==selected)return;
   }
  }));
  if(changed&&root&&epoch===active&&state.selected===selected&&!state.edit)redrawDetailBackground();
 }
 function editor(d){const draft=state.editDraft||{positive:d.metadata.positive,negative:d.metadata.negative,notes:d.annotation.notes||''};return `<form data-g-edit><h3>${txt('edit')}</h3><p class="muted">${txt('editHelp')}</p><label class="field">${txt('positive')}<textarea name="positive" rows="6" maxlength="32768">${esc(draft.positive)}</textarea></label><label class="field">${txt('negative')}<textarea name="negative" rows="4" maxlength="32768">${esc(draft.negative)}</textarea></label><label class="field">${txt('notes')}<textarea name="notes" rows="3" maxlength="32768">${esc(draft.notes)}</textarea></label><div class="gallery-actions"><button class="button" type="submit">${txt('save')}</button>${btn(txt('cancel'),'cancel-edit')}${btn(txt('reset'),'reset-edit','',tags.isPending(d.id)||annotationResets.has(d.id)?'disabled':'')}</div></form>`;}
 function watchLabel(s){return s.watchError?'watchError':!s.watchEnabled?'watchOff':s.paused||sourceProgress(sharedSource(s))?.status==='paused'?'watchPaused':s.watching?'watching':'watchStarting';}
 function sourceRows(){return [...state.sources].sort((a,b)=>String(a.path||a.name).localeCompare(String(b.path||b.name),getLocale(),{numeric:true,sensitivity:'base'})).map(s=>{
  const shared=sharedSource(s),progress=sourceProgress(shared),running=isSourceRunning(shared),paused=progress?.status==='paused',busy=state.sourceActions.has(s.id)||state.sourceBusy;
  const status=paused?'paused':running?'scanning':progress?.status==='error'?'error':['idle','ready','error','cancelled'].includes(s.status)?s.status:'idle';
  const expanded=state.expandedSources.has(s.id),detailsId='gallery-source-details-'+s.id;
  return `<article class="folder-source-card" data-g-source-card="${esc(s.id)}" aria-busy="${busy}"><div class="folder-source-row">
   <div class="folder-source-identity"><div class="folder-source-name"><strong>${icon('folder')}${esc(s.name||s.path)}</strong><span class="folder-source-watch-state ${s.watchError?'warning':''}">${txt(watchLabel(s))}</span></div><p class="folder-source-path">${esc(s.path)}</p></div>
   <div class="folder-source-count"><span class="folder-source-mobile-label">${txt('images')}</span><strong>${Number(s.count||0).toLocaleString(getLocale())}</strong></div>
   <div class="folder-source-local"><span class="folder-source-mobile-label">${txt('folderLocalScan')}</span><span class="folder-source-state ${status==='error'?'warning':''}">${txt(status)}</span>${running&&progress?.phase?`<small>${esc(t('assetProgress.'+progress.phase))}</small>`:''}</div>
   <button type="button" class="icon-button folder-source-expand" data-g-action="toggle-source-details" data-value="${esc(s.id)}" aria-expanded="${expanded}" aria-controls="${esc(detailsId)}" aria-label="${txt(expanded?'hideFolderDetails':'showFolderDetails',{path:s.path||s.name})}" title="${txt(expanded?'folderHideDetails':'folderShowDetails')}">${icon('chevron-right')}</button>
   </div><div class="folder-source-details" id="${esc(detailsId)}" data-g-source-details="${esc(s.id)}" ${expanded?'':'hidden'}>
   <p class="muted small">${txt('lastScan',{date:s.lastScanAt?date(s.lastScanAt):tr('neverScanned')})}</p><div class="folder-source-progress">${renderSourceProgress(shared)}${s.sharedProgress?`<p class="asset-progress-help">${txt('sharedFolderProgressHelp')}</p>`:''}</div>${s.error!==shared.progress?.error?notice(s.error):''}
   <section class="folder-source-watch"><label class="gallery-check"><input type="checkbox" data-g-watch="${esc(s.id)}" ${s.watchEnabled?'checked':''} ${busy?'disabled':''} aria-label="${txt('watchFolderLabel',{path:s.path||s.name})}">${txt('watchFolder')}</label><p class="muted small">${txt('watchHelp')}</p>${notice(s.watchError)}</section>
   <div class="gallery-actions folder-source-actions">${issuesButton(s.id)}${running?btn(txt('pauseScan'),'pause-scan',s.id,busy?'disabled':''):paused?btn(txt('resumeScan'),'resume-scan',s.id,busy?'disabled':''):btn(txt('rescan'),'scan',s.id,busy?'disabled':'')}${btn(txt('remove'),'remove',s.id,running||busy?'disabled':'')}</div>
   ${state.removeSource===s.id?`<div class="gallery-notice" data-g-remove-confirm="${esc(s.id)}"><strong>${txt('removeQuestion')}</strong><p>${txt('removeHelp')}</p><div class="gallery-actions">${btn(txt('cancel'),'cancel-remove',s.id,busy?'disabled':'')}${btn(txt('confirmRemove'),'confirm-remove',s.id,busy||running?'disabled':'')}</div></div>`:''}</div></article>`;
 }).join('');}
 const sourceKey=path=>{const value=String(path||'').trim(),windows=/^(?:[a-z]:|\\\\|\/\/)/i.test(value);return windows?value.replace(/\\/g,'/').replace(/\/+$/,'').toLowerCase():value.replace(/\/+$/,'')||'/';};
 function sourcePaths(){return [...state.sourceSelection.values()];}
 function setSourceSelected(path,selected=true){if(state.sourceBusy)return false;path=String(path||'').trim();if(!path)return false;const key=sourceKey(path);if(selected){if(!state.sourceSelection.has(key)&&state.sourceSelection.size>=100){state.manageError=tr('folderSelectionLimit');return false;}state.sourceSelection.set(key,path);}else state.sourceSelection.delete(key);return true;}
 function sourceDirectory(){
  if(!state.browse)return'';const dir=state.directory,disabled=state.sourceBusy?'disabled':'';
  const checkbox=(path,label,current=false)=>`<label class="gallery-directory-select${current?' current':''}"><input type="checkbox" data-g-source-select="${esc(path)}" aria-label="${txt('selectFolder',{path})}" ${state.sourceSelection.has(sourceKey(path))?'checked':''} ${disabled}>${current?`<span>${esc(label)}</span>`:''}</label>`;
  return `<section class="gallery-directory" aria-label="${txt('browse')}"><div class="gallery-actions">${dir?.path?btn(txt('drives'),'directory','',disabled):''}${dir?.parent?btn(txt('parent'),'directory',dir.parent,disabled):''}</div>${dir?.path?`<code>${esc(dir.path)}</code>${checkbox(dir.path,tr('choose'),true)}`:''}<div class="gallery-directory-list folder-directory-list">${(dir?.path?dir.items||[]:dir?.roots||[]).map(item=>renderFolderBrowserEntry({checkboxHtml:checkbox(item.path,item.name),nameHtml:esc(item.name||item.path),browseAttributes:`data-g-action="directory" data-value="${esc(item.path)}" aria-label="${txt('openFolderNamed',{name:item.name||item.path})}"`,disabled:state.sourceBusy,icon})).join('')}</div>${!dir&&!state.directoryError?`<p role="status">${txt('rootLoading')}</p>`:''}</section>`;
 }
 function directoryDialog(){return `<dialog class="folder-directory-dialog gallery-directory-dialog" data-g-dialog="directory" aria-label="${txt('browse')}"><header class="gallery-dialog-header"><h2>${txt('browse')}</h2>${btn(icon('x'),'hide-browser','',`aria-label="${txt('close')}"`)}</header>${notice(state.directoryError)}${state.manageError?notice(state.manageError):''}<p class="muted">${txt('selectFoldersHelp')}</p><div class="gallery-directory-path"><input data-g-directory-path value="${esc(state.directoryPath)}" aria-label="${txt('path')}" placeholder="${txt('pathPlaceholder')}">${btn(txt('go'),'browse-path')}</div>${sourceDirectory()}<footer class="gallery-actions"><span>${txt('folderCount',{count:state.sourceSelection.size})}</span>${btn(txt('reviewFolders'),'hide-browser')}</footer></dialog>`;}
 function sourceBasket(){return `<section class="gallery-source-basket" aria-label="${txt('selectedFolders')}"><div class="gallery-section-title"><h3>${txt('folderCount',{count:state.sourceSelection.size})}</h3>${btn(txt('clearFolders'),'clear-source-selection','',state.sourceBusy||!state.sourceSelection.size?'disabled':'')}</div>${state.sourceSelection.size?`<ul>${[...state.sourceSelection.values()].map(path=>`<li><code>${esc(path)}</code>${btn(txt('removeSelection'),'unselect-source',path,`${state.sourceBusy?'disabled':''} aria-label="${txt('removeFolderSelection',{path})}"`)}</li>`).join('')}</ul>`:`<p class="muted">${txt('selectFoldersHelp')}</p>`}</section>`;}
 function sourceResults(){
  if(!state.sourceResults.length)return'';const registered=state.sourceResults.filter(item=>item.status==='registered').length,failed=state.sourceResults.filter(item=>item.status!=='registered'||item.scanStarted===false).length;
  return `<section class="gallery-source-results" aria-label="${txt('registrationResults')}"><p role="status">${txt('registrationSummary',{registered,failed})}</p><ul>${state.sourceResults.map(item=>{const key=item.status==='registered'?(item.scanStarted===false?'registeredScanFailed':'registeredScanning'):'registrationFailed';return `<li data-source-result="${item.status==='registered'?(item.scanStarted===false?'warning':'success'):'error'}"><code>${esc(item.path)}</code><span>${txt(key)}</span>${item.error?`<small>${esc(typeof item.error==='string'?item.error:item.error.message||tr('requestFailed'))}</small>`:''}</li>`;}).join('')}</ul></section>`;
 }
 function sourceSummary(){return txt('folderSummary',{folders:state.sources.length,images:state.sources.reduce((n,s)=>n+(Number(s.count)||0),0).toLocaleString(getLocale())});}
 function manageDialog(){const count=sourcePaths().length;return `<dialog class="gallery-manage folder-manager gallery-folder-manager" data-g-dialog="manage" aria-labelledby="gallery-folders-title"><header class="gallery-dialog-header folder-manager-header"><div><h2 id="gallery-folders-title">${txt('manage')}</h2><div class="folder-manager-summary" data-g-source-summary>${sourceSummary()}</div></div><div class="folder-manager-header-actions"><button type="button" class="button folder-manager-add-shortcut" data-g-action="add-folders">${txt('add')}</button><button type="button" class="icon-button" data-g-action="close-manage" aria-label="${txt('close')}">${icon('x')}</button></div></header><div class="folder-manager-errors" data-g-source-errors>${notice(state.manageError)}</div><div class="folder-manager-layout"><section class="folder-manager-registry" aria-label="${txt('registeredFolders')}"><h3>${txt('registeredFolders')}</h3><p class="folder-manager-help">${txt('registeredFoldersHelp')}</p><div class="folder-source-columns" aria-hidden="true"><span>${txt('folders')}</span><span>${txt('images')}</span><span>${txt('folderLocalScan')}</span><span></span></div><div class="gallery-sources folder-source-list">${sourceRows()}</div><p class="folder-manager-empty" data-g-sources-empty ${state.sources.length?'hidden':''}>${txt('noRegisteredFolders')}</p></section><aside class="folder-manager-add" aria-labelledby="gallery-add-folders-title"><h3 id="gallery-add-folders-title">${txt('add')}</h3><p class="folder-manager-help">${txt('selectFoldersHelp')}</p><form data-g-source-form aria-busy="${state.sourceBusy}"><label class="field">${txt('path')}<input name="path" data-g-path value="${esc(state.path)}" placeholder="${txt('pathPlaceholder')}" ${state.sourceBusy?'disabled':''}></label><div class="gallery-actions">${btn(icon('folder')+txt('browse'),'browse','',state.sourceBusy?'disabled':'')}${btn(txt('addSelection'),'add-source-selection','',state.sourceBusy||!state.path.trim()?'disabled':'')}</div><div data-g-source-selection>${sourceBasket()}</div><div class="gallery-source-submit"><button class="button primary" type="submit" data-g-source-submit ${state.sourceBusy||!count?'disabled':''}>${txt(state.sourceBusy?'registeringFolders':'registerFolders',{count})}</button><small>${txt('backgroundScanHelp')}</small></div></form><div data-g-source-results>${sourceResults()}</div><p class="folder-manager-help">${txt('readOnlyOriginals')}</p></aside></div></dialog>`;}
 async function registerSources(){
  if(state.sourceBusy)return;const paths=sourcePaths();if(!paths.length)return;if(paths.length>100){state.manageError=tr('folderSelectionLimit');redraw();return;}const epoch=active;state.sourceBusy=true;state.sourceResults=[];state.manageError='';redraw();
  try{
   const result=await api('/api/gallery/sources/batch','POST',{paths});if(epoch!==active)return;state.sourceResults=result.items||[];
   for(const item of state.sourceResults)if(item.status==='registered')state.sourceSelection.delete(sourceKey(item.path));
   await refresh(false,{background:true});
  }catch(error){if(epoch===active&&error.name!=='AbortError')state.manageError=error.message;}
  finally{if(epoch===active){state.sourceBusy=false;redraw();}}
 }
 function collectionDialog(){return `<dialog class="gallery-manage" data-g-dialog="collection" aria-label="${txt('newCollection')}"><h2>${txt('newCollection')}</h2><form data-g-collection-form><label class="field">${txt('collectionName')}<input name="name" maxlength="120" required></label><div class="gallery-actions"><button type="submit" class="button">${txt('create')}</button>${btn(txt('cancel'),'close-collection')}</div></form></dialog>`;}
 function previewDialog(){const video=isGalleryVideo(state.detail);return `<dialog class="gallery-full-preview ${state.zoom?'actual':''}" data-g-dialog="preview" aria-label="${txt('preview')}"><header>${originalDownload(state.detail)}${video?'':btn(txt(state.zoom?'fit':'actual'),'zoom')}${btn(icon('x'),'close-preview','',`aria-label="${txt('close')}"`)}</header><div>${video?videoPreview(state.detail,{detail:true,full:true}):`<img src="${esc(state.detail.previewUrl)}" alt="${esc(state.detail.file)}">`}</div></dialog>`;}
 function comparisonDialog(){
  const [left,right]=state.comparison,ratio=left.width>0&&left.height>0?left.width/left.height:1;
  const differentRatio=right.width>0&&right.height>0&&Math.abs(ratio-right.width/right.height)>.01;
  return `<dialog class="gallery-comparison" data-g-dialog="comparison" aria-labelledby="gallery-comparison-title"><header><div><h2 id="gallery-comparison-title">${txt('compareImages')}</h2><p id="gallery-comparison-help">${txt('compareDragHelp')}</p></div>${btn(icon('x')+txt('close'),'close-comparison','',`aria-label="${txt('closeComparison')}"`)}</header><div class="gallery-comparison-viewport"><div class="gallery-comparison-stage" data-g-compare-stage data-g-compare-ratio="${ratio}" style="--compare-position:${state.comparisonPosition}%">${[right,left].map((item,index)=>`<div class="gallery-comparison-layer ${index?'is-left':'is-right'}">${previewImage(item)}<span class="gallery-image-error" hidden>${txt('errorImage')}</span></div>`).join('')}<span class="gallery-comparison-label is-left" aria-hidden="true">A</span><span class="gallery-comparison-label is-right" aria-hidden="true">B</span><span class="gallery-comparison-divider" aria-hidden="true"><span>‹ ›</span></span><input type="range" min="0" max="100" step="1" value="${state.comparisonPosition}" data-g-compare-position aria-label="${txt('compareDivider')}" aria-describedby="gallery-comparison-help"></div></div><footer class="gallery-comparison-captions">${[left,right].map((item,index)=>`<div><b aria-hidden="true">${index?'B':'A'}</b><span><strong>${esc(item.file)}</strong><small>${item.width&&item.height?esc(item.width)+' × '+esc(item.height)+' · ':''}${esc(bytes(item.size))}</small></span></div>`).join('')}</footer>${differentRatio?`<p class="gallery-comparison-fit-note">${txt('compareAspectHelp')}</p>`:''}</dialog>`;
 }
 function retainFocus(){
  const focused=document.activeElement;if(!focused||!root?.contains(focused))return()=>{};
  if(focused.matches?.('[data-g-list-status] > summary'))return()=>{if(document.activeElement!==focused)root?.querySelector('[data-g-list-status] > summary')?.focus({preventScroll:true});};
  const selector=focused.closest?.('[data-g-tags-form]')&&focused.name==='tags'?'[data-g-tags-form] [name="tags"]':focused.hasAttribute?.('data-g-search')?'[data-g-search]':focused.dataset?.assetFolderSort?'[data-asset-folder-sort='+JSON.stringify(focused.dataset.assetFolderSort)+']':filterKeys.includes(focused.dataset?.gSelect)?'[data-g-select="'+focused.dataset.gSelect+'"]':focused.dataset?.gSourceSelect?'[data-g-source-select='+JSON.stringify(focused.dataset.gSourceSelect)+']':focused.hasAttribute?.('data-g-path')?'[data-g-path]':focused.hasAttribute?.('data-g-directory-path')?'[data-g-directory-path]':focused.hasAttribute?.('data-asset-navigation-toggle')?'[data-asset-navigation-toggle]:not([hidden])':focused.dataset?.gWatch?'[data-g-watch='+JSON.stringify(focused.dataset.gWatch)+']':focused.dataset?.gAction?'[data-g-action='+JSON.stringify(focused.dataset.gAction)+']'+(focused.dataset.value!==undefined?'[data-value='+JSON.stringify(focused.dataset.value)+']':''):focused.closest?.('[data-g-edit]')&&['positive','negative','notes'].includes(focused.name)?'[data-g-edit] [name="'+focused.name+'"]':null;
  const start=focused.selectionStart,end=focused.selectionEnd,scroll=focused.scrollTop;
  return()=>{if(!selector)return;const next=root?.querySelector(selector);if(!next||next===focused&&document.activeElement===focused)return;next.focus({preventScroll:true});if(typeof start==='number')next.setSelectionRange?.(start,end);next.scrollTop=scroll;};
 }
 function showDialogs(){root?.querySelectorAll('[data-g-dialog]').forEach(dialog=>{if(dialog.open)return;dialog.showModal();dialog.addEventListener('cancel',event=>{event.preventDefault();closeDialog(dialog.dataset.gDialog);},{once:true});});}
 function patchManageDialog({background=false}={}){
  const current=root?.querySelector('[data-g-dialog="manage"]'),template=document.createElement?.('template');
  if(!state.manage||!current||!template?.content)return false;
  const restoreFocus=retainFocus();
  // Keep the dialog, form and path input alive while scans refresh their status.
  // Only explicit folder actions update the selection basket and picker.
  template.innerHTML=manageDialog();const next=template.content.querySelector('[data-g-dialog="manage"]');
  const patch=(selector)=>{const node=current.querySelector(selector),replacement=next.querySelector(selector);if(node&&replacement&&node.innerHTML!==replacement.innerHTML)node.innerHTML=replacement.innerHTML;};
  patch('[data-g-source-summary]');patch('[data-g-source-errors]');
  const list=current.querySelector('.gallery-sources'),nextList=next.querySelector('.gallery-sources');
  if(list&&nextList&&sourcesMarkup!==sourceRows()){
   const previous=new Map([...list.querySelectorAll('[data-g-source-card]')].map(node=>[node.dataset.gSourceCard,node]));
   let position=0;for(const replacement of [...nextList.children]){const node=previous.get(replacement.dataset.gSourceCard);if(node){if(node.innerHTML!==replacement.innerHTML)node.innerHTML=replacement.innerHTML;node.setAttribute('aria-busy',replacement.getAttribute('aria-busy'));if(list.children[position]!==node)list.insertBefore(node,list.children[position]||null);previous.delete(replacement.dataset.gSourceCard);}else list.insertBefore(replacement,list.children[position]||null);position++;}
   for(const node of previous.values())node.remove();sourcesMarkup=sourceRows();
  }
  const empty=current.querySelector('[data-g-sources-empty]');if(empty)empty.hidden=Boolean(state.sources.length);
  if(!background){
   const basket=current.querySelector('.gallery-source-basket ul'),top=basket?.scrollTop||0;
   patch('[data-g-source-selection]');patch('[data-g-source-results]');
   const nextBasket=current.querySelector('.gallery-source-basket ul');if(nextBasket)nextBasket.scrollTop=top;
   const form=current.querySelector('[data-g-source-form]'),input=current.querySelector('[data-g-path]');
   form?.setAttribute('aria-busy',String(state.sourceBusy));if(input){input.disabled=state.sourceBusy;if(input.value!==state.path)input.value=state.path;}
   for(const selector of ['[data-g-action="browse"]','[data-g-action="add-source-selection"]','[data-g-source-submit]']){const node=current.querySelector(selector),replacement=next.querySelector(selector);if(node&&replacement){node.disabled=replacement.disabled;if(selector==='[data-g-source-submit]')node.innerHTML=replacement.innerHTML;}}
   const browser=root.querySelector('[data-g-dialog="directory"]');
   if(state.browse){
    template.innerHTML=directoryDialog();const replacement=template.content.querySelector('[data-g-dialog="directory"]');
    if(browser){const positions=['.gallery-directory','.gallery-directory-list'].map(selector=>[selector,browser.querySelector(selector)?.scrollTop||0]);if(browser.innerHTML!==replacement.innerHTML)browser.innerHTML=replacement.innerHTML;for(const [selector,scrollTop]of positions){const node=browser.querySelector(selector);if(node)node.scrollTop=scrollTop;}}
    else current.after(replacement);
   }else if(browser){browser.close();browser.remove();}
   showDialogs();
  }
  restoreFocus();return true;
 }
 // On a wide screen the detail opens in place of the quick preview: that panel
 // widens over the right of the browser while the list stays usable beside it,
 // and picking another picture in the list changes the detail in place.
 function docked(){
  if(!state.selected||globalThis.document?.documentElement?.dataset.uiViewport!=='wide')return false;
  return !isGalleryAudio(state.detail||state.items.find(item=>item.id===state.selected));
 }
 // The list is laid out once in its new shape (grid or film strip); every
 // visible card then glides from where it was to where it is (transform only),
 // the stage opens or closes from the quick preview's edge, and the detail's
 // tiles are drawn in one after another once the stage is open.
 const dockEase='cubic-bezier(.2,.9,.25,1)';
 function centerMarked(){
  const scroller=root?.querySelector('.asset-library-scroll'),id=state.selected||state.quickId;if(!scroller||!id)return;
  const card=[...scroller.querySelectorAll('.gallery-grid>[data-g-card]')].find(node=>node.dataset.gCard===id);if(!card)return;
  const area=scroller.getBoundingClientRect(),rect=card.getBoundingClientRect();
  if(root.querySelector('.gallery-browser')?.dataset.galleryDocked==='true')scroller.scrollLeft+=rect.left-area.left-(area.width-rect.width)/2;
  else scroller.scrollTop+=rect.top-area.top-(area.height-rect.height)/2;
 }
 function dockTiles(){return [...(root?.querySelectorAll('.gallery-dock :is(.asset-detail-heading,.asset-detail-toolbar,.asset-detail-actions,.gallery-hero,[data-gallery-detail-tab=generation]>*,.gallery-dock-tile,.gallery-relations>.gallery-section-title,.gallery-relation-group>h4,.gallery-relation)')||[])];}
 function dockFlip(apply,opening){
  const scrollerOf=()=>root?.querySelector('.asset-library-scroll');
  const cards=()=>[...(root?.querySelectorAll('.gallery-grid>[data-g-card]')||[])];
  if(!root||isMotionReduced()||typeof Element==='undefined'||typeof Element.prototype.animate!=='function'){apply();centerMarked();return;}
  const inside=(rect,area)=>area&&rect.right>area.left&&rect.left<area.right&&rect.bottom>area.top&&rect.top<area.bottom;
  const area=scrollerOf()?.getBoundingClientRect(),before=new Map();
  for(const card of cards()){const rect=card.getBoundingClientRect();if(inside(rect,area))before.set(card.dataset.gCard,rect);}
  const panel=(root.querySelector('.gallery-dock')||root.querySelector('.gallery-quick'))?.getBoundingClientRect();
  apply();centerMarked();
  const now=scrollerOf()?.getBoundingClientRect(),marked=state.selected||state.quickId;
  for(const card of cards()){
   const rect=card.getBoundingClientRect();if(!inside(rect,now))continue;
   // The closing picture flies to where its card ends up, not to where the
   // card's glide starts.
   if(card.dataset.gCard===marked){const img=card.querySelector('img:not(.icon)'),box=img?.getBoundingClientRect();if(box)img.assetMotionRect={left:box.left,top:box.top,width:box.width,height:box.height,until:Date.now()+1500};}
   const from=before.get(card.dataset.gCard);
   if(from){const dx=from.left-rect.left,dy=from.top-rect.top,sx=from.width/rect.width,sy=from.height/rect.height;
    if(Math.abs(dx)>.5||Math.abs(dy)>.5||Math.abs(sx-1)>.005)card.animate([{transformOrigin:'0 0',transform:`translate(${dx}px,${dy}px) scale(${sx},${sy})`},{transformOrigin:'0 0',transform:'none'}],{duration:580,easing:dockEase});}
   else card.animate([{opacity:0,transform:'scale(.9)'},{opacity:1,transform:'none'}],{duration:420,delay:120,easing:dockEase,fill:'backwards'});
  }
  if(!panel)return;
  if(opening){const dock=root.querySelector('.gallery-dock');if(!dock)return;const rect=dock.getBoundingClientRect(),cut=Math.max(0,panel.left-rect.left);
   dock.animate([{clipPath:`inset(0px 0px 0px ${cut}px)`},{clipPath:'inset(0px 0px 0px 0px)'}],{duration:580,easing:dockEase});
   dockTiles().forEach((tile,index)=>tile.animate([{opacity:0,transform:'translateY(16px)'},{opacity:1,transform:'none'}],{duration:480,delay:180+Math.min(index,14)*45,easing:dockEase,fill:'backwards'}));}
  else{const quick=root.querySelector('.gallery-quick');if(!quick)return;const rect=quick.getBoundingClientRect();
   quick.animate([{opacity:0,transform:`translateX(${Math.min(160,panel.left-rect.left)}px)`},{opacity:1,transform:'none'}],{duration:520,delay:80,easing:dockEase,fill:'backwards'});}
 }
 // Another picture opened on the open stage: its information settles in.
 function dockSwapMotion(){
  if(!root||isMotionReduced()||typeof Element==='undefined'||typeof Element.prototype.animate!=='function')return;
  root.querySelector('.gallery-dock .gallery-stage-glow')?.animate([{opacity:0},{}],{duration:600,easing:'ease-out'});
  root.querySelector('.gallery-dock .gallery-hero')?.animate([{opacity:.35,transform:'scale(.985)'},{opacity:1,transform:'none'}],{duration:340,easing:dockEase});
  [...root.querySelectorAll('.gallery-dock :is(.asset-detail-content-body,.asset-detail-related-content)')].forEach((pane,index)=>pane.animate([{opacity:0,transform:'translateY(8px)'},{opacity:1,transform:'none'}],{duration:320,delay:index*50,easing:dockEase,fill:'backwards'}));
 }
 // Opening and closing the docked detail swaps only the right panel; the list,
 // its loaded thumbnails and scroll stay as they are.
 function swapDock(open){
  const browser=root?.querySelector('.gallery-browser'),current=browser?.querySelector(open?'.gallery-quick':'.gallery-dock'),template=document.createElement?.('template');
  if(!browser||!current||!template?.content){redraw();return;}
  template.innerHTML=open?'<div class="gallery-dock">'+inspection()+'</div>':quickPreview();
  const next=template.content.firstElementChild;current.replaceWith(next);if(!open)quickMarkup.set(next,quickPreview());
  browser.hidden=false;browser.inert=false;browser.removeAttribute('aria-hidden');
  if(open)browser.dataset.galleryDocked='true';else delete browser.dataset.galleryDocked;
  justified.sync();
  browser.dataset.galleryQuickOpen=String(state.quickOpen);browser.dataset.galleryQuickShut=String(quickShut);
  const marked=state.selected||state.quickId;
  for(const card of browser.querySelectorAll('.gallery-grid>[data-g-card]'))card.classList.toggle('selected',card.dataset.gCard===marked);
  motion.sync();videos.sync();audioWaveforms.sync();syncAudioButtons();
  if(open)setTimeout(()=>{if(root&&docked())previewLoader.sync();},640);else previewLoader.sync();
 }
 // The film strip keeps the open picture in view and reads more pictures as it
 // nears its end; a vertical wheel scrolls it sideways.
 function keepStripCardVisible(id){
  const scroller=root?.querySelector('.gallery-browser[data-gallery-docked=true] .asset-library-scroll'),card=scroller&&[...scroller.querySelectorAll('.gallery-grid>[data-g-card]')].find(node=>node.dataset.gCard===id);if(!card)return;
  const area=scroller.getBoundingClientRect(),rect=card.getBoundingClientRect();
  if(rect.left<area.left+24||rect.right>area.right-24)scroller.scrollBy({left:rect.left-area.left-(area.width-rect.width)/2,behavior:isMotionReduced()?'auto':'smooth'});
 }
 function stripWheel(event){
  const scroller=event.target.closest?.('.gallery-browser[data-gallery-docked=true] .asset-library-scroll');if(!scroller||event.ctrlKey||Math.abs(event.deltaX)>Math.abs(event.deltaY))return;
  event.preventDefault();scroller.scrollLeft+=event.deltaY;
 }
 // The list reads its next page by itself as it nears its end: downward in the
 // grid, sideways in the film strip. A screen the first page does not fill
 // keeps reading until it does. Hidden lists (no size) never read.
 function autoMore(){
  const scroller=root?.querySelector('.asset-library-scroll');
  if(!scroller||!scroller.clientHeight||!scroller.clientWidth||stripLoading||state.loading||!state.listLoaded||state.items.length>=state.total)return;
  const strip=!!scroller.closest('.gallery-browser[data-gallery-docked=true]');
  if(strip?scroller.scrollLeft+scroller.clientWidth<scroller.scrollWidth-480:scroller.scrollTop+scroller.clientHeight<scroller.scrollHeight-Math.max(1400,scroller.clientHeight*2))return;
  stripLoading=true;void refresh(true).finally(()=>{stripLoading=false;globalThis.requestAnimationFrame?.(autoMore);});
 }
 // A next page only adds cards at the end: insert those and the new footer
 // instead of rebuilding every loaded card, which grew slower with each page.
 function appendCards(known){
  const grid=root?.querySelector('.gallery-main .gallery-grid'),footer=root?.querySelector('.gallery-main .asset-list-footer'),template=document.createElement?.('template');
  if(!grid||!template?.content||!footer&&fixedMediaType==='audio')return false;
  const fresh=state.items.filter(item=>!known.has(item.id));
  if(fresh.length)grid.insertAdjacentHTML('beforeend',fresh.map(card).join(''));
  if(footer){template.innerHTML=listFooter();const nextFooter=template.content.firstElementChild;if(nextFooter)footer.replaceWith(nextFooter);}
  const end=root.querySelector('.gallery-main [data-g-list-end]');if(end)end.outerHTML=listEnd();
  workspaceMarkup=workspace();redrawBackground({list:false});return true;
 }
 function stripScroll(event){if(event.target?.matches?.('.asset-library-scroll')){autoMore();syncToTop(event.target);}}
 // Back to top: shows once the list is well past its first screens.
 let topShown=false;
 function syncToTop(scroller){
  const shown=!scroller.closest('.gallery-browser[data-gallery-docked=true]')&&scroller.scrollTop>scroller.clientHeight*1.5;
  if(shown===topShown)return;topShown=shown;
  const button=root?.querySelector('.gallery-main .gallery-to-top');if(!button)return;
  button.dataset.shown=String(shown);if(shown){button.removeAttribute('tabindex');button.removeAttribute('aria-hidden');}else{button.setAttribute('tabindex','-1');button.setAttribute('aria-hidden','true');}
 }
 function toTop(){
  const scroller=root?.querySelector('.gallery-main .asset-library-scroll');if(!scroller)return;
  // Follows the app's own motion setting. A long way down jumps to two screens
  // from the top first, then glides the rest and settles.
  if(document.documentElement.dataset.motion==='reduced'){scroller.scrollTop=0;return;}
  const start=Math.min(scroller.scrollTop,scroller.clientHeight*2),began=performance.now(),duration=520;scroller.scrollTop=start;
  const step=now=>{const t=Math.min(1,(now-began)/duration);scroller.scrollTop=start*Math.pow(1-t,3);if(t<1)requestAnimationFrame(step);};
  requestAnimationFrame(step);
 }
 let stripLoading=false;
 function redraw(){
  if(!root)return;const browser=root.querySelector('.gallery-browser');if(browser){browser.dataset.galleryQuickOpen=String(state.quickOpen);browser.dataset.galleryQuickShut=String(quickShut);}const listStatus=root.querySelector('[data-g-list-status]');if(listStatus)state.listStatusOpen=listStatus.open;if(state.manage&&!state.issuesOpen&&patchManageDialog()){redrawBackground();return;}const restoreFocus=retainFocus();
  const issueDetails=[...root.querySelectorAll('[data-g-issue-detail][open]')].map(node=>node.dataset.gIssueDetail);
  const sourcePositions=['[data-g-dialog="issues"]','[data-g-dialog="manage"]','.gallery-directory','.gallery-source-basket ul','.asset-navigation-content','.asset-library-scroll'].map(selector=>({selector,top:root.querySelector(selector)?.scrollTop||0}));
  const detailView=root.querySelector('[data-asset-detail]'),sameImage=detailView?.dataset.assetId===state.selected;
  const positions=assetDetailScrollSelectors.map(selector=>({selector,top:root.querySelector(selector)?.scrollTop||0}));
  const relatedOpen=root.querySelector('.asset-detail-related')?.open;
  const expanded=sameImage?[...root.querySelectorAll('[data-g-expansion][open]')].map(node=>node.dataset.gExpansion):[];
  root.querySelectorAll('dialog[open]').forEach(d=>d.close());
  const markup=render(),template=document.createElement?.('template');
  previewLoader.retain();
  if(template?.content&&typeof root.replaceChildren==='function'){template.innerHTML=markup;previewLoader.preserve(root,template.content);root.replaceChildren(template.content);}else root.innerHTML=markup;
  scopeMarkup=scope();workspaceMarkup=workspace();headerMarkup=libraryHeader();sourcesMarkup=sourceRows();
  navigationPanel.restore(root);
  showDialogs();
  for(const node of root.querySelectorAll('[data-g-issue-detail]'))if(issueDetails.includes(node.dataset.gIssueDetail))node.open=true;
  for(const node of root.querySelectorAll('[data-g-expansion]'))if(expanded.includes(node.dataset.gExpansion))node.open=true;
  if(sameImage){const related=root.querySelector('.asset-detail-related');if(related&&relatedOpen!==undefined)related.open=relatedOpen;}
  for(const {selector,top}of sourcePositions){const node=root.querySelector(selector);if(node)node.scrollTop=top;}
  restoreFocus();motion.sync();previewLoader.sync();comparisonControl.sync();videos.sync();audioWaveforms.sync();syncAudioButtons();syncFolderProgress();syncControls();justified.sync();placeFilters();
  if(sameImage)for(const {selector,top}of positions){const node=root.querySelector(selector);if(node)node.scrollTop=top;}
 }
 function redrawBackground({list=true}={}){
  // Folder scans update the hidden browser behind the detail. Keep its actual nodes,
  // textarea selection, disclosure state, preview zoom and scroll positions intact.
  if(!root)return;const browser=root.querySelector('.gallery-browser');if(browser){browser.dataset.galleryQuickOpen=String(state.quickOpen);browser.dataset.galleryQuickShut=String(quickShut);}const listStatus=root.querySelector('[data-g-list-status]');if(listStatus)state.listStatusOpen=listStatus.open;const restoreFocus=retainFocus(),nextScope=scope(),nextWorkspace=list?workspace():workspaceMarkup,nextHeader=libraryHeader();
  if(headerMarkup!==nextHeader){const node=root.querySelector('.gallery-library-header');if(node){node.outerHTML=nextHeader;headerMarkup=nextHeader;}}
  if(scopeMarkup!==nextScope){const node=root.querySelector('.gallery-scope');if(node){const top=root.querySelector('.asset-navigation-content')?.scrollTop||0;node.outerHTML=nextScope;const next=root.querySelector('.asset-navigation-content');if(next)next.scrollTop=top;scopeMarkup=nextScope;}}
  if(workspaceMarkup!==nextWorkspace){const node=root.querySelector('.gallery-main');if(node){
   const template=document.createElement?.('template');
   if(template?.content){template.innerHTML=nextWorkspace;patchAssetWorkspace(node,template.content.querySelector('.gallery-main'),{gridSelector:'.gallery-grid',cardAttribute:'data-g-card',inputSelector:'[data-g-search]',preserveSelectors:['.gallery-days','.asset-browse-controls','.gallery-toolbar','.gallery-filter-row','.gallery-filters']});}
   else node.outerHTML=nextWorkspace;
   workspaceMarkup=nextWorkspace;
  }}
  patchManageDialog({background:true});
  patchQuickPreview();
  navigationPanel.restore(root);
  restoreFocus();videos.sync();audioWaveforms.sync();syncAudioButtons();syncFolderProgress();syncControls();justified.sync();placeFilters();
 }
 function redrawDetailBackground({preserveRaw=true}={}){
  const current=root?.querySelector('[data-asset-detail]'),template=document.createElement?.('template');
  if(!current||!template?.content){redraw();return;}
  const restoreFocus=retainFocus(),positions=assetDetailScrollSelectors.map(selector=>[selector,current.querySelector(selector)?.scrollTop||0]);
  const relatedOpen=current.querySelector('.asset-detail-related')?.open,expanded=[...current.querySelectorAll('[data-g-expansion][open]')].filter(node=>preserveRaw||node.dataset.gExpansion!=='raw').map(node=>node.dataset.gExpansion);
  template.innerHTML=inspection();const next=template.content.querySelector('[data-asset-detail]');
  // Retain the whole video ancestry before reusing any images: moving a poster
  // into a detached template would leave a preserved player without its poster.
  if(!patchAssetDetail(current,next)){
   previewLoader.preserve(current,next);
   const images=[...current.querySelectorAll('img')];for(const image of [...next.querySelectorAll('img')]){const previous=images.find(item=>item.outerHTML===image.outerHTML);if(previous){image.replaceWith(previous);images.splice(images.indexOf(previous),1);}}
   current.replaceWith(next);
  }
  const updated=root.querySelector('[data-asset-detail]');
  for(const node of updated.querySelectorAll('[data-g-expansion]'))if(expanded.includes(node.dataset.gExpansion))node.open=true;
  const related=updated.querySelector('.asset-detail-related');if(related&&relatedOpen!==undefined)related.open=relatedOpen;
  restoreFocus();motion.sync();previewLoader.sync();videos.sync();audioWaveforms.sync();syncAudioButtons();syncFolderProgress();
  for(const [selector,top]of positions){const node=updated.querySelector(selector);if(node)node.scrollTop=top;}
 }
 function redrawRelatedBackground(){
  const current=root?.querySelector('.asset-detail-related-content'),template=document.createElement?.('template');
  if(!current||!template?.content){redrawDetailBackground();return;}
  const restoreFocus=retainFocus(),pane=current.closest('.asset-detail-related'),top=pane?.scrollTop||0,bodyTop=current.scrollTop||0;
  const expanded=[...current.querySelectorAll('[data-g-expansion][open]')].map(node=>node.dataset.gExpansion);
  template.innerHTML=inspection();const next=template.content.querySelector('.asset-detail-related-content');
  if(!next)return;
  const updated=patchAssetDetailContent(current,next)?current:next;if(updated===next)current.replaceWith(next);
  for(const node of updated.querySelectorAll('[data-g-expansion]'))if(expanded.includes(node.dataset.gExpansion))node.open=true;
  if(pane)pane.scrollTop=top;updated.scrollTop=bodyTop;restoreFocus();
 }
 async function refreshSelectedMetadata(){
  const item=state.items.find(item=>item.id===state.selected),detail=state.detail;
  if(!item||!detail||state.edit||state.detailLoading||detailReadToken)return;
  const revision=value=>JSON.stringify([value.summary||{},value.thumbnailUrl||'',value.preparationStatus||'',value.cacheState||'',!!value.stale]);
  if(revision(item)===revision(detail))return;
  const metadataChanged=JSON.stringify(item.summary||{})!==JSON.stringify(detail.summary||{}),previewChanged=item.thumbnailUrl!==detail.thumbnailUrl;
  if(!metadataChanged&&!previewChanged&&(item.stale||['pending','stale'].includes(item.cacheState)))return;
  const key=item.id+':'+revision(item);if(detailRefreshKey===key)return;
  detailRefreshKey=key;const selected=state.selected,token=detailSeq,quietToken=++quietDetailSeq,epoch=active;
  try{
   const value=await api('/api/gallery/images/'+enc(selected));
   if(!root||epoch!==active||token!==detailSeq||quietToken!==quietDetailSeq||state.selected!==selected||state.edit)return;
   state.detail=value;state.detailError='';redrawDetailBackground();void loadRelationModels(value);filenameLookup.start();
  }catch(error){if(error.name!=='AbortError'&&root&&epoch===active&&token===detailSeq&&quietToken===quietDetailSeq&&!state.edit){state.detailError=error.message;redrawDetailBackground();}}
  finally{if(quietToken===quietDetailSeq)detailRefreshKey='';}
 }
 function rememberBrowser(){
  const browser=root?.querySelector('.gallery-browser');
  browserPosition={x:globalThis.window?.scrollX||0,y:globalThis.window?.scrollY||0,top:browser?.scrollTop||0,left:browser?.scrollLeft||0,panes:['.asset-navigation-content','.asset-library-scroll'].map(selector=>({selector,top:root?.querySelector(selector)?.scrollTop||0}))};
 }
 function rememberDetail(){
  if(!root||!state.detail||state.detail.id!==state.selected)return;
  const view={positions:assetDetailScrollSelectors.map(selector=>[selector,root.querySelector(selector)?.scrollTop||0]),expanded:[...root.querySelectorAll('[data-g-expansion][open]')].map(node=>node.dataset.gExpansion),relatedOpen:root.querySelector('.asset-detail-related')?.open,rawOpen,detailTab:state.detailTab,x:globalThis.window?.scrollX||0,y:globalThis.window?.scrollY||0,edit:state.edit,editDraft:state.editDraft?{...state.editDraft}:null};
  detailSnapshots.delete(state.selected);detailSnapshots.set(state.selected,{detail:state.detail,view});
  while(detailSnapshots.size>4)detailSnapshots.delete(detailSnapshots.keys().next().value);
 }
 function restoreDetailView(view){
  if(!view||!root||!state.selected)return;
  for(const node of root.querySelectorAll('[data-g-expansion]'))node.open=view.expanded.includes(node.dataset.gExpansion);
  const related=root.querySelector('.asset-detail-related');if(related&&view.relatedOpen!==undefined)related.open=view.relatedOpen;
  globalThis.window?.scrollTo?.(view.x,view.y);motion.sync();
  for(const [selector,top]of view.positions){const node=root.querySelector(selector);if(node)node.scrollTop=top;}
 }
 function restoreBrowser(){
  if(!browserPosition||!root||state.selected)return;const browser=root.querySelector('.gallery-browser');
  if(browser){browser.scrollTop=browserPosition.top;browser.scrollLeft=browserPosition.left;}
  for(const{selector,top}of browserPosition.panes||[]){const node=root.querySelector(selector);if(node)node.scrollTop=top;}
  globalThis.window?.scrollTo?.(browserPosition.x,browserPosition.y);
 }
 function closeDetail(options={}){
  if(!state.selected)return Promise.resolve();if(closingDetail)return closingDetail;
  filenameLookup.stop();state.filenameLookupError='';
  rememberDetail();
  const selected=state.selected,epoch=active,token=++detailSeq;let closed=false;
  closingDetail=Promise.resolve(motion.leave(()=>{
   if(epoch!==active||state.selected!==selected||detailSeq!==token)return;
   const wasDocked=docked();
   // The quick preview comes back showing the picture that was open.
   if(wasDocked){state.quickId=selected;state.quickDetail=state.detail;state.quickOpen=true;}
   state.selected='';state.detail=null;state.detailLoading=false;state.detailError='';state.edit=false;state.editDraft=null;state.preview=false;rawOpen=false;
   if(wasDocked)dockFlip(()=>swapDock(false),false);else{redraw();restoreBrowser();}closed=true;
  })).then(()=>{if(closed&&epoch===active&&!state.selected&&options.history!==false)onDetailChange(null,options);}).finally(()=>{closingDetail=null;});
  return closingDetail;
 }
 function closeDialog(which){if(which==='comparison'){state.comparison=null;redraw();restoreBrowser();root?.querySelector('[data-g-action="compare-selected"]')?.focus({preventScroll:true});return;}if(which==='issues'){state.issuesOpen=false;state.issuesLoading=false;issuesSequence++;redraw();root?.querySelector('[data-g-action="scan-results"]')?.focus({preventScroll:true});return;}if(which==='directory'){state.browse=false;directorySeq++;redraw();root?.querySelector('[data-g-action="browse"]')?.focus({preventScroll:true});return;}if(which==='preview')state.preview=false;else if(which==='manage'){state.manage=false;state.browse=false;}else if(which==='collection')state.newCollection=false;else return closeDetail();redraw();}
 let refreshReads=0;
 const backgroundVisible=()=>!(root?.ownerDocument||globalThis.document)?.hidden;
 async function refresh(more=false,{background=false,reset=false}={}){
  if(background&&!backgroundVisible())return;
  refreshReads++;
  if(reset){const scroller=root?.querySelector('.asset-library-scroll');if(scroller)scroller.scrollTop=0;}
  clearTimeout(timer);const token=++seq,epoch=active,wanted=more?60:Math.max(60,reset?0:state.items.length),offset=more?state.items.length:0;
  const current=()=>root&&token===seq&&epoch===active;
  const query={q:state.q,sourceId:state.sourceId,folder:state.folder,format:state.format,mediaType:fixedMediaType||state.mediaType,sort:state.sort,favorite:String(state.favorite),...(state.origin!=='library'?{origin:state.origin,...(state.origin==='canvas'?{originState:state.originState,...(state.originWork?{workId:state.originWork}:{})}:{})}:{}),...(state.collectionId?{collectionId:state.collectionId}:{}),...Object.fromEntries(filterKeys.filter(key=>state[key]).map(key=>[key,state[key]]))};
  const page=(start,count)=>api('/api/gallery/images?'+new URLSearchParams({...query,offset:String(start),limit:String(Math.min(120,count))}));
  state.loading=!background;
  try{
   const results=await Promise.allSettled([
     more?Promise.resolve():api(scopedPath('/api/gallery/sources')).then(sources=>{if(current()){state.sources=sources.items;watchStamp=sourceStamp(sources.items);watchRead=Date.now();state.sourcesLoaded=true;progressSummary.observe(state.sources);redrawBackground();}}),
    (async()=>{
     const first=await page(offset,wanted);if(!current())return;
     const items=[...first.items];let list=first,lastPage=first;
     if(!state.items.length){state.items=items;state.folders=list.folders;state.total=list.total;state.favorites=list.favorites;state.searchIndex=list.searchIndex||null;redrawBackground();}
     // Retain the loaded window while its remaining pages refresh; never shrink
     // a long browser view to the API's first page during a background update.
     while(!more&&items.length<wanted&&items.length<list.total&&lastPage.items.length){
      lastPage=await page(items.length,wanted-items.length);if(!current())return;list=lastPage;items.push(...lastPage.items);
     }
     if(!current())return;
      const known=more?new Set(state.items.map(item=>item.id)):null;
      state.items=[...new Map((more?[...state.items,...items]:items).map(item=>[item.id,item])).values()];state.folders=list.folders;state.total=list.total;state.favorites=list.favorites;state.searchIndex=list.searchIndex||null;state.listLoaded=true;if(!(known&&appendCards(known)))redrawBackground();syncDetailNav();globalThis.requestAnimationFrame?.(autoMore);
      if(!state.selected&&state.items.length&&!state.items.some(item=>item.id===state.quickId)&&!(fixedMediaType==='audio'&&state.quickId&&state.quickDetail?.id===state.quickId))void quickView(state.items[0].id,{reveal:false});
      if(!more)void loadTypeFacets();
      await refreshSelectedMetadata();
    })(),
    api(scopedPath('/api/gallery/collections')).then(collections=>{if(current()){const changed=JSON.stringify(state.collections)!==JSON.stringify(collections.items);state.collections=collections.items;redrawBackground();if(changed&&state.detail&&root?.querySelector('[data-asset-detail]'))redrawDetailBackground();}}),
   ]);
   if(current())state.error=results.filter(result=>result.status==='rejected'&&result.reason?.name!=='AbortError').map(result=>result.reason.message).join(' · ');
  }catch(e){if(e.name!=='AbortError'&&current())state.error=e.message;}
  finally{refreshReads--;if(current()){state.loading=false;redrawBackground();schedule();}}
 }
 // (2026-12-08) A watched folder made the page read its whole list (up to 120 things, the folders and the collections) every
 // three seconds although nothing had changed. While only watching, it now reads the folders' state alone and reads the list
 // again when that state moved (a scan ran, a count or its update time changed), or every 20 seconds to catch what changed elsewhere.
 const sourceStamp=list=>JSON.stringify((list||[]).map(source=>{const progress=source.progress||{};return [source.id,source.count,source.status,source.watchEnabled,source.scan?.count,source.scan?.at,progress.runId,progress.status,progress.updatedAt,progress.indexed,progress.added,progress.updated,progress.missing,source.sharedProgress?.updatedAt];}));
 let watchStamp='',watchRead=0;
 async function watchTick(){timer=null;if(!root||!backgroundVisible())return;const epoch=active;let changed=true;
  try{const sources=await api(scopedPath('/api/gallery/sources'));if(!root||epoch!==active)return;changed=sourceStamp(sources.items)!==watchStamp||Date.now()-watchRead>20000;}catch{changed=false;}
  if(!root||epoch!==active||timer)return;if(changed)await refresh(false,{background:true});else schedule();}
 function schedule(){clearTimeout(timer);timer=null;const preparing=state.sources.some(source=>isSourceRunning(source)||isSourceRunning(sharedSource(source)))||state.searchIndex?.pending>0||state.searchIndex?.presencePending>0;if(root&&backgroundVisible()&&(preparing||state.sources.some(s=>s.watchEnabled)))timer=preparing?setTimeout(()=>refresh(false,{background:true}),1000):setTimeout(watchTick,3000);}
 function visibilityChanged(){clearTimeout(timer);timer=null;if(root&&backgroundVisible()&&!refreshReads&&!queryTimer)void refresh(false,{background:true});}
 async function inspect(id,remote=false,options={}){
  for(const audio of root?.querySelectorAll('audio')||[])audio.pause();
  if(!id)return;const wasOpen=!!state.selected;const changed=state.selected!==id;if(changed){modelSearch.close();rememberDetail();}
  filenameLookup.stop();state.filenameLookupError='';
  const token=++detailSeq,epoch=active,cached=!remote&&options.restoring?detailSnapshots.get(id):null;
  const knownItem=cached?.detail||state.items.find(item=>item.id===id),publishAfterRead=fixedMediaType&&!knownItem;
  detailReadToken=token;
  state.comparison=null;
  if(changed){rawOpen=false;rawValue=null;rawText='';state.promptOpen=false;}
  if(!remote){if(!state.selected&&(!options.restoring||!browserPosition))rememberBrowser();motion.capture(options.origin||null);}
  state.selected=id;state.detailLoading=!cached;state.detailError='';state.edit=!!cached?.view.edit;state.editDraft=cached?.view.editDraft?{...cached.view.editDraft}:null;
  const quickRead=!remote&&!cached&&state.quickDetail?.id===id?state.quickDetail:null;if(quickRead)state.detailLoading=false;
  if(!remote)state.detail=cached?.detail||quickRead||null;if(cached){rawOpen=cached.view.rawOpen;state.detailTab=cached.view.detailTab||'generation';}else if(changed)state.detailTab='generation';if(!wasOpen&&docked())dockFlip(()=>swapDock(true),true);
  // Docked, the list stays as it is: only the detail and the marked card change.
  else if(wasOpen&&docked()){redrawDetailBackground();if(changed)dockSwapMotion();for(const card of root?.querySelectorAll('.gallery-grid>[data-g-card]')||[])card.classList.toggle('selected',card.dataset.gCard===id);keepStripCardVisible(id);}
  else redraw();
  if(!remote){if(cached)restoreDetailView(cached.view);else motion.enter();if(changed&&options.history!==false&&!publishAfterRead)onDetailChange({type:isGalleryAudio(knownItem)?'audio':isGalleryVideo(knownItem)?'video':fixedMediaType||'image',id},options);}
  try{
   const detail=await api('/api/gallery/images/'+enc(id)+(remote?'/resolve':''),remote?'POST':'GET',remote?{}:undefined);
   // Opened from the quick preview's reading, the stage is already filled:
   // the fresh reading waits until the stage has finished opening.
   if(quickRead&&!wasOpen&&docked()&&!isMotionReduced())await new Promise(resolve=>setTimeout(resolve,640));
   if(root&&token===detailSeq&&epoch===active&&state.selected===id){
    const actualType=isGalleryAudio(detail)?'audio':isGalleryVideo(detail)?'video':'image';
    if(fixedMediaType&&actualType!==fixedMediaType&&openMedia){
     await closeDetail({history:false});
     if(root&&epoch===active)await openMedia(id,{...options,mediaType:actualType,replace:true});
     return;
    }
    if(!(cached&&state.edit))state.detail=detail;
    const item=state.items.find(i=>i.id===id);if(item)Object.assign(item,{width:detail.width,height:detail.height,summary:detail.summary});
    if(!remote&&changed&&options.history!==false&&publishAfterRead)onDetailChange({type:actualType,id},options);
   }
  }
  catch(e){if(e.name!=='AbortError'&&token===detailSeq&&epoch===active&&state.selected===id){state.detailError=e.message;if(e.status===404){detailSnapshots.delete(id);previewLoader.invalidate(id);state.detail=null;state.edit=false;state.editDraft=null;}}}
  finally{if(token===detailSeq&&epoch===active&&state.selected===id){state.detailLoading=false;if(!cached&&!docked())redraw();else if(!cached||!state.edit)redrawDetailBackground();if(state.detail){void loadRelationModels(state.detail);filenameLookup.start();}}if(detailReadToken===token)detailReadToken=0;}
 }
 async function directory(p=''){if(state.sourceBusy)return;const token=++directorySeq,epoch=active;state.browse=true;state.directory=null;state.directoryError='';state.directoryPath=p;redraw();try{const value=await api('/api/directories?path='+enc(p));if(token!==directorySeq||epoch!==active)return;state.directory=value;state.directoryPath=value.path||'';}catch(e){if(token!==directorySeq||epoch!==active)return;if(e.name!=='AbortError')state.directoryError=e.message;}redraw();}
 async function sourceAction(id,action,enabled){
  if(state.sourceBusy||state.sourceActions.has(id))return;
  const source=state.sources.find(item=>item.id===id);if(!source)return;
  if(action==='confirm-remove'&&(state.removeSource!==id||isSourceRunning(sharedSource(source))))return;
  const epoch=active;state.sourceActions.add(id);state.manageError='';redraw();
  try{
   const suffix={scan:'/scan','cancel-scan':'/cancel','pause-scan':'/pause','resume-scan':'/resume',watch:'/watch','confirm-remove':''}[action];
   await api('/api/gallery/sources/'+enc(id)+suffix,action==='confirm-remove'?'DELETE':'POST',action==='watch'?{enabled}:{});
   if(epoch!==active)return;
   if(action==='confirm-remove'){state.removeSource='';state.expandedSources.delete(id);if(state.sourceId===id){state.sourceId='all';state.folder='all';}}
   if(action==='watch')source.watchEnabled=enabled;
   await refresh(false,{background:true});
  }catch(error){if(epoch===active&&error.name!=='AbortError')state.manageError=error.message;}
  finally{if(epoch===active){state.sourceActions.delete(id);redraw();}}
 }
 async function copy(value){try{await navigator.clipboard.writeText(value||'');toast(tr('copied'),{kind:'success'});}catch{toast(getLocale()==='ko'?'복사하지 못했습니다. 텍스트를 선택해 직접 복사하세요.':'Could not copy. Select the text and copy it manually.',{kind:'error'});}}
 async function cleanCopy(){
  const d=state.detail;if(!d||isGalleryVideo(d))return;if(!confirm(tr('cleanCopyHelp')))return;
  const image=new Image();image.src=d.previewUrl;await image.decode();
  if(image.naturalWidth*image.naturalHeight>64000000)throw new Error(tr('cleanCopyLarge'));
  const canvas=document.createElement('canvas');canvas.width=image.naturalWidth;canvas.height=image.naturalHeight;
  const context=canvas.getContext('2d');if(!context)throw new Error(tr('cleanCopyFailed'));context.drawImage(image,0,0);
  const mime={png:'image/png',jpg:'image/jpeg',webp:'image/webp'}[d.format]||'image/png';
  const blob=await new Promise(resolve=>canvas.toBlob(resolve,mime,0.95));canvas.width=canvas.height=1;if(!blob)throw new Error(tr('cleanCopyFailed'));
  const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=d.name+'.clean.'+({ 'image/png':'png','image/jpeg':'jpg','image/webp':'webp'}[blob.type]||'png');a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
 }
 function filter(){clearTimeout(queryTimer);const wasDetail=Boolean(state.selected);state.selectedIds.clear();state.selected='';state.detail=null;refresh(false,{reset:true});if(wasDetail)redraw();else redrawBackground();}
 function handleInput(e){
  if(e.target?.matches?.('[data-g-zoom]')){justified.setRowHeight(e.target.value);return;}
  tags.input(e.target);
  const field=e.target,key=field.dataset?.gSelect,isFilter=textFilterKeys.includes(key);
  if(field.hasAttribute('data-g-search')||isFilter){
   if(isFilter&&key!=='baseModel'&&field.checkValidity&&!field.checkValidity())return;
   state[isFilter?key:'q']=field.value;if(key==='baseModel')state.modelFamily='';clearTimeout(timer);clearTimeout(queryTimer);seq++;
   const hadSelection=state.selectedIds.size>0;state.selectedIds.clear();
   if(isFilter){const clear=root?.querySelector('[data-g-action="clear-filters"]');if(clear)clear.disabled=!filterKeys.some(key=>state[key]);updateFilterCount();}
   if(hadSelection)redrawBackground();
   queryTimer=setTimeout(()=>refresh(false,{reset:true}),220);
  }
  if(field.hasAttribute('data-g-directory-path'))state.directoryPath=field.value;
  if(field.hasAttribute('data-g-path')&&!state.sourceBusy){state.path=field.value;const add=root?.querySelector('[data-g-action="add-source-selection"]');if(add)add.disabled=!state.path.trim();}
  if(field.closest('[data-g-edit]')&&state.editDraft)state.editDraft[field.name]=field.value;
 }
 async function action(action,value,origin){const actionEpoch=active;try{
  if(action==='prompt-more'){
   state.promptOpen=!state.promptOpen;const ko=getLocale()==='ko';
   for(const body of root?.querySelectorAll('.gallery-dock .gallery-prompt-body')||[]){body.style.setProperty('--prompt-full',body.scrollHeight+'px');body.classList.toggle('is-open',state.promptOpen);}
   for(const button of root?.querySelectorAll('.gallery-dock .gallery-prompt-more')||[]){button.setAttribute('aria-expanded',String(state.promptOpen));button.textContent=state.promptOpen?(ko?'접기':'Show less'):(ko?'전체 보기':'Show all');}
   return;
  }
  if(action==='quick-close'){state.quickOpen=false;for(const media of root?.querySelectorAll('.gallery-quick audio,.gallery-quick video')||[])media.pause();redrawBackground();return;}
  if(action==='stage-play'){void toggleAudioStage(origin).catch(()=>toast(tr('audioUnavailable'),{kind:'error'}));return;}
  if(action==='audio-kind'){if(['','music','voice','radio','other'].includes(value)){state.audioKind=state.audioKind===value?'':value;filter();}return;}
  if(action==='audio-select'){
   const item=state.items.find(row=>row.id===value);if(!item||value===(state.quickId||state.items[0]?.id))return;
   const player=root?.querySelector('.gallery-audio-quick audio'),wasPlaying=!!player&&!player.paused&&!player.ended,view=quickView(value);
   if(wasPlaying&&item.availability==='available')void root?.querySelector('.gallery-audio-quick audio')?.play().catch(()=>{});
   syncAudioButtons();await view;return;
  }
  if(action==='audio-play'){
   const item=state.items.find(item=>item.id===value);if(item?.availability!=='available')return;
   if(state.quickId!==value)void quickView(value);else{state.quickOpen=true;redrawBackground();}
   const player=root?.querySelector('.gallery-audio-quick audio');if(!player)return;
   if(!player.paused)player.pause();else void player.play().catch(()=>toast(tr('audioUnavailable'),{kind:'error'}));
   syncAudioButtons();return;
  }
  // A sound is named where its name stands: the field opens in the heading, Enter keeps it, Esc leaves it, an empty name takes the title away.
  if(action==='audio-title'){const heading=root?.querySelector('.gas-heading h2');if(!heading||heading.querySelector('input'))return;const was=state.detail?.id===value?String(state.detail.annotation?.title||''):'',input=document.createElement('input');input.className='gas-title-field';input.maxLength=160;input.value=was;input.placeholder=getLocale()==='ko'?'이 소리의 제목':'A title for this sound';input.setAttribute('aria-label',getLocale()==='ko'?'제목':'Title');heading.replaceChildren(input);input.focus();input.select();let settled=false;
   const done=async save=>{if(settled)return;settled=true;if(save&&input.value.trim()!==was){try{const saved=await api('/api/gallery/images/'+enc(value)+'/annotation','POST',{title:input.value});if(!root||actionEpoch!==active)return;const title=saved?.annotation?.title||'';if(state.detail?.id===value)state.detail={...state.detail,annotation:{...(state.detail.annotation||{}),title}};const found=state.items.find(i=>i.id===value);if(found)found.title=title;}catch(error){toast(error.message,'error');}}if(root)redraw();};
   input.addEventListener('keydown',event=>{event.stopPropagation();if(event.key==='Enter')void done(true);else if(event.key==='Escape')void done(false);});input.addEventListener('blur',()=>void done(false));return;}
  if(action==='quick-audio-previous'||action==='quick-audio-next'){const current=state.quickId||state.items[0]?.id,next=state.items.findIndex(item=>item.id===current)+(action==='quick-audio-previous'?-1:1),playing=root?.querySelector('.gallery-audio-quick audio'),wasPlaying=!!playing&&!playing.paused&&!playing.ended;if(state.items[next]){const view=quickView(state.items[next].id);if(wasPlaying)void root?.querySelector('.gallery-audio-quick audio')?.play().catch(()=>{});await view;}return;}
  if(action==='quick-audio-favorite'){const detail=state.quickDetail||state.items.find(item=>item.id===value);if(detail){const result=await api('/api/gallery/images/'+enc(value)+'/favorite','POST',{favorite:!detail.favorite});if(!root||actionEpoch!==active)return;detail.favorite=result.favorite;const item=state.items.find(item=>item.id===value);if(item)item.favorite=result.favorite;redrawBackground();}return;}
  if(action==='quick-audio-transcribe'){const d=state.quickDetail||state.items.find(item=>item.id===value);if(d?.availability==='available')await openVoice?.({kind:'stt',source:{assetId:d.id,name:d.file},title:d.file});return;}
  if(action==='quick-audio-reuse'){
   const d=state.quickDetail;if(!d||d.id!==value)return;const metadata=d.metadata||{};
   if(metadata.voice?.settings)await openVoice?.({settings:metadata.voice.settings,referenceSource:metadata.voice.referenceSource||metadata.voice.source||null,kind:'tts',title:metadata.audio?.title||d.file,sourceReference:{type:'gallery',id:d.id}});
   else if(metadata.radio?.settings)await openRadio?.({settings:metadata.radio.settings,title:metadata.audio?.title||d.file,sourceReference:{type:'gallery',id:d.id}});
   else if(metadata.music?.settings)await openMusic?.({settings:metadata.music.settings,sourceReference:{type:'gallery',id:d.id}});return;
  }
  if(action==='open-composer'){navigate('composer',fixedMediaType==='video'?'video':fixedMediaType==='audio'?'music':'image');return;}
  if(action==='open-tasks'){navigate('tasks','all');return;}
  if(action==='reset-view'){Object.assign(state,{origin:'library',originWork:'',originState:'used',q:'',sourceId:'all',folder:'all',format:'all',favorite:false,collectionId:'',mediaType:fixedMediaType||'all'});for(const key of filterKeys)state[key]='';redraw();filter();return;}
  if(tags.action(action))return;
  if(action==='filter-tag'){await closeDetail();if(!root)return;state.tag=value;state.filtersOpen=true;redraw();filter();return;}

  if(action==='find-model'){modelSearch.open(value);return;}
  if(action==='retry-model-lookup'){state.filenameLookupError='';filenameLookup.start({force:true});redrawRelatedBackground();return;}
  if(action==='unlink-model'){
   if(state.linkBusy||!state.detail?.relations?.some(r=>r.referenceKey===value&&r.userLink))return;
   filenameLookup.stop();const id=state.detail.id,epoch=active;state.linkBusy=true;state.detailError='';redrawDetailBackground();
   try{const detail=await api('/api/gallery/images/'+enc(id)+'/model-links','DELETE',{referenceKey:value,modelLinksRevision:state.detail.modelLinksRevision});if(root&&epoch===active&&state.selected===id){state.detail=detail;detailSnapshots.delete(id);toast(tr('modelLinkRemoved'),{kind:'success'});}}
   catch(error){if(root&&epoch===active&&state.selected===id&&error.name!=='AbortError'){state.detailError=error.message;toast(error.message,{kind:'error'});}}
   finally{state.linkBusy=false;if(root&&epoch===active&&state.selected===id)redrawDetailBackground();}return;
  }
  if(state.sourceBusy&&['browse','browse-path','directory','choose','add-source-selection','unselect-source','clear-source-selection'].includes(action))return;
  if(action==='selection-mode'){state.selectionMode=!state.selectionMode;if(!state.selectionMode)state.selectedIds.clear();redraw();}
  if(action==='select-loaded'){for(const item of state.items)if(state.selectedIds.size<500)state.selectedIds.add(item.id);redraw();}
  if(action==='clear-selection'){state.selectedIds.clear();redraw();}
  if(action==='compare-selected'){const items=comparisonItems();if(items.length!==2)return;rememberBrowser();state.comparison=items.map(item=>({...item}));state.comparisonPosition=50;redraw();}
  if(action==='batch-collection-to'||action==='batch-collection-from'){if(!state.collections.some(c=>c.id===value))return;state.bulkCollection=value;value=action==='batch-collection-to'?'add':'remove';action='batch-collection';for(const menu of root?.querySelectorAll('.gallery-select-menu[open]')||[])menu.open=false;}
  if(action==='batch-favorite'||action==='batch-collection'){
   const ids=[...state.selectedIds];if(!ids.length)return;
   const body=action==='batch-favorite'?{ids,action:'favorite',favorite:value==='true'}:{ids,action:'collection',collectionId:state.bulkCollection,mode:value};
   await api('/api/gallery/batch','POST',body);if(!root||actionEpoch!==active)return;await refresh();if(root&&actionEpoch===active)toast(tr('saved'),{kind:'success'});
  }
  if(action==='batch-studio'){if(!selectedImagesOnly())return;if(state.selectedIds.size>20){toast(tr('studioLimit'));return;}openStudio?.({imageIds:[...state.selectedIds],source:'gallery'});}
  if(action==='refresh-types'){await loadTypeFacets(true);return;}
  if(action==='rail-group'){railShut.has(value)?railShut.delete(value):railShut.add(value);try{globalThis.localStorage?.setItem(RAIL_KEY,JSON.stringify([...railShut]));}catch{/* kept for this visit only */}redrawBackground();const opened=!railShut.has(value)&&root?.querySelector('[data-rail-group="'+value+'"] .gallery-rail-group-body');if(opened)opened.dataset.opening='';return;}
  if(action==='quick-shut'){quickShut=!quickShut;try{globalThis.localStorage?.setItem(QUICK_SHUT_KEY,quickShut?'1':'');}catch{/* kept for this visit */}
   if(quickShut)for(const media of root?.querySelectorAll('.gallery-quick audio,.gallery-quick video')||[])media.pause();
   const browser=root?.querySelector('.gallery-browser');if(browser)browser.dataset.galleryQuickShut=String(quickShut);
   (quickShut?root?.querySelector('.gallery-quick-reopen'):root?.querySelector('.gallery-quick-shut'))?.focus?.({preventScroll:true});return;}
if(action==='quick-prev'||action==='quick-next'){const at=state.items.findIndex(row=>row.id===state.quickId),next=state.items[at+(action==='quick-prev'?-1:1)];if(!next)return;
   const card=[...(root?.querySelectorAll('.gallery-grid>[data-g-card]')||[])].find(node=>node.dataset.gCard===next.id);card?.scrollIntoView?.({block:'nearest',behavior:isMotionReduced()?'auto':'smooth'});
   await quickView(next.id,{reveal:false});return;}
if(action==='select-day'){const day=state.items.filter(item=>dayKeyOf(item)===value),all=day.length&&day.every(item=>state.selectedIds.has(item.id));for(const item of day){if(all)state.selectedIds.delete(item.id);else if(state.selectedIds.size<500)state.selectedIds.add(item.id);}redraw();return;}
if(action==='rail-models'){state.railModelsAll=!state.railModelsAll;redrawBackground();const list=root?.querySelector('[data-rail-group=types] .gallery-rail-group-body');if(list)list.dataset.opening='';return;}
  if(action==='drop-chip'){const reset={modelFamily:{modelFamily:''},baseModel:{baseModel:''},audioKind:{audioKind:''},format:{format:'all'},favorite:{favorite:false},collectionId:{collectionId:''},folder:{sourceId:'all',folder:'all'},availability:{availability:''},metadata:{metadata:''},workflow:{workflow:''},tag:{tag:''},minWidth:{minWidth:''},minHeight:{minHeight:''}}[value];if(!reset)return;Object.assign(state,reset);updateFilterCount();filter();redraw();return;}
  if(action==='model-family'){if(state.typeFacets?.families.some(family=>family.value===value)){Object.assign(state,{modelFamily:value,baseModel:''});filter();}return;}
  if(action==='origin'){Object.assign(state,{origin:value,originWork:'',originState:'used',sourceId:'all',folder:'all',favorite:false,collectionId:''});filter();}
  if(action==='origin-work'){Object.assign(state,{origin:'canvas',originWork:state.originWork===value?'':value,sourceId:'all',folder:'all',favorite:false,collectionId:''});filter();}
  if(action==='origin-state'){Object.assign(state,{origin:'canvas',originState:value==='discarded'?'discarded':'used'});filter();}
  if(action==='all'){Object.assign(state,{origin:'library',originWork:'',originState:'used',sourceId:'all',folder:'all',favorite:false,collectionId:'',baseModel:'',modelFamily:'',metadata:'',workflow:'',audioKind:''});filter();}
  if(action==='favorites'){Object.assign(state,{sourceId:'all',folder:'all',favorite:!state.favorite,collectionId:''});filter();}
  if(action==='source'){state.expandedFolders.add(folderTreeKey(value));Object.assign(state,{sourceId:value,folder:'all',favorite:false,collectionId:''});filter();}
  if(action==='toggle-folder'){state.expandedFolders.has(value)?state.expandedFolders.delete(value):state.expandedFolders.add(value);redrawBackground();}
  if(action==='folder'){const [sourceId,folder]=JSON.parse(value);if(state.sources.some(source=>source.id===sourceId)){state.expandedFolders.add(value);Object.assign(state,{sourceId,folder,favorite:false,collectionId:''});filter();}}
  if(action==='collection'){Object.assign(state,{sourceId:'all',folder:'all',favorite:false,collectionId:value});filter();}
  if(action==='view'){state.view=value;redraw();}
  if(action==='filters'){state.filtersOpen=!state.filtersOpen;redraw();}
  if(action==='clear-filters'){for(const key of filterKeys){state[key]='';const input=root?.querySelector('[data-g-select="'+key+'"]');if(input)input.value='';}const clear=root?.querySelector('[data-g-action="clear-filters"]');if(clear)clear.disabled=true;updateFilterCount();filter();}
  if(action==='to-top')toTop();
  if(action==='retry'||action==='more')await refresh(action==='more');
  if(action==='delete-asset'&&state.detail?.availability==='available'){assetDelete.open({...state.detail,kind:'image'});return;}
  if(action==='remove-record'&&!state.detailLoading&&state.detail?.id===state.selected&&state.detail.availability==='missing'){assetRecordRemoval.open(state.detail);return;}
  if(action==='move-asset'&&state.detail?.availability==='available'){assetMove.open({...state.detail,kind:'image'});return;}
  if(action==='batch-delete'&&selectionAvailable()){assetDelete.open(selectedAssets());return;}
  if(action==='batch-remove-records'&&selectionMissing()){assetRecordRemoval.open(selectedAssets());return;}
  if(action==='batch-move'&&selectionAvailable()){assetMove.open(selectedAssets());return;}
  if(action==='inspect'){if(state.selectionMode)toggleSelected(value);else{
   // Opening the track the bar is playing carries on from the same moment on the stage.
   const bar=root?.querySelector('.gallery-audio-bar audio'),barId=state.quickId||state.items[0]?.id,at=bar&&barId===value&&!bar.paused&&!bar.ended?bar.currentTime:null;
   await inspect(value,false,{origin:origin?.querySelector?.('img')||origin?.closest?.('[data-g-card]')?.querySelector?.('.gallery-cover img')||origin});
   const stage=at===null?null:root?.querySelector('.gallery-audio-stage .gas-player audio');
   if(stage){bar.pause();const start=()=>{stage.currentTime=Math.min(at,Math.max(0,(stage.duration||at)-.05));void stage.play().catch(()=>{});};if(stage.readyState>=1)start();else{stage.addEventListener('loadedmetadata',start,{once:true});stage.load?.();}}
  }}
  if(action==='quick-view'){if(state.selectionMode)toggleSelected(value);else if(docked())await inspect(value,false,{origin:origin?.querySelector?.('img')||origin});else await quickView(value);}
  if(action==='quick-edit'){const item=state.items.find(row=>row.id===value);if(item?.availability==='available'){if(isGalleryVideo(item))await openVideoEdit?.({assetId:item.id,name:item.file});else if(isStillImage(item))await openImage?.({assetId:item.id,name:item.file});}}
  if(action==='quick-video'){const item=state.items.find(row=>row.id===value);if(item?.availability==='available'&&isStillImage(item))await openVideo?.({assetId:item.id,name:item.file});}
  if(action==='detail-tab'&&['generation','raw','file','tags'].includes(value)){state.detailTab=value;rawOpen=value==='raw';redrawDetailBackground({preserveRaw:false});}
  if(action==='dismiss-scan-summary'){if(progressSummary.dismiss(state.sources)){redrawBackground();root?.querySelector('[data-g-action="manage"]')?.focus({preventScroll:true});}}
  if(action==='scan-results')await openIssues(value);
  if(action==='refresh-scan-results')await loadIssues();
  if(action==='more-scan-results')await loadIssues({append:true});
  if(action==='review-issue-image'){closeDialog('issues');if(openMedia)await openMedia(value);else await inspect(value);}
  if(action==='issue-folder-controls'){state.issuesOpen=false;state.issuesLoading=false;issuesSequence++;state.manage=true;state.manageError='';state.expandedSources.add(value);redraw();}
  if(action==='manage'){state.manage=true;state.manageError='';redraw();}
  if(action==='add-folders'){const input=root?.querySelector('[data-g-path]');input?.scrollIntoView?.({block:'nearest',behavior:'auto'});input?.focus({preventScroll:true});}
  if(action==='toggle-source-details'){state.expandedSources.has(value)?state.expandedSources.delete(value):state.expandedSources.add(value);redraw();}
  if(action.startsWith('close-'))closeDialog({'close-detail':'inspect','close-preview':'preview','close-comparison':'comparison','close-manage':'manage','close-collection':'collection','close-issues':'issues'}[action]);
  if(['scan','cancel-scan','pause-scan','resume-scan','confirm-remove'].includes(action))await sourceAction(value,action);
  if(action==='remove'){const source=state.sources.find(item=>item.id===value);if(source&&!state.sourceBusy&&!state.sourceActions.has(value)&&!isSourceRunning(sharedSource(source))){state.removeSource=value;state.expandedSources.add(value);state.manageError='';redraw();root?.querySelector('[data-g-action="cancel-remove"][data-value='+JSON.stringify(value)+']')?.focus({preventScroll:true});}}
  if(action==='cancel-remove'&&state.removeSource===value&&!state.sourceActions.has(value)){state.removeSource='';redraw();root?.querySelector('[data-g-action="remove"][data-value='+JSON.stringify(value)+']')?.focus({preventScroll:true});}
  if(action==='browse'||action==='directory')await directory(action==='browse'?(state.path.trim()||state.directory?.path||''):value);
  if(action==='browse-path')await directory(state.directoryPath.trim());
  if(action==='hide-browser')closeDialog('directory');
  if(action==='choose'){setSourceSelected(value);redraw();}
  if(action==='add-source-selection'){if(setSourceSelected(state.path))state.path='';redraw();}
  if(action==='unselect-source'){setSourceSelected(value,false);redraw();}
  if(action==='clear-source-selection'){state.sourceSelection.clear();redraw();}
  if(action==='preview'&&state.detail){videos.pauseAll();state.preview=true;state.zoom=false;redraw();}
  if(action==='zoom'&&isStillImage(state.detail)){state.zoom=!state.zoom;redraw();}
  if(action==='previous'||action==='next'){const i=state.items.findIndex(i=>i.id===state.selected)+(action==='previous'?-1:1);if(state.items[i])await inspect(state.items[i].id);}
  if(action==='favorite'){const item=state.detail?.id===value?state.detail:state.items.find(i=>i.id===value);if(item){const result=await api('/api/gallery/images/'+enc(value)+'/favorite','POST',{favorite:!item.favorite});if(!root||actionEpoch!==active)return;item.favorite=result.favorite;const found=state.items.find(i=>i.id===value);if(found)found.favorite=result.favorite;redraw();await refresh(false,{background:true});}}
  if(action==='copy')await copy(value==='notes'?state.detail.annotation.notes:value.startsWith('recorded-')?galleryGenerationDisplay(state.detail).recorded?.[value.slice(9)]:value.startsWith('original-')?(state.detail.originalMetadata||state.detail.metadata)[value.slice(9)]:state.detail.metadata[value]);
  if(action==='analyze-image'&&canAnalyzeImage(state.detail))await openPromptReference?.({assetId:state.detail.id,name:state.detail.file});
  if(action==='edit-image'&&state.detail?.availability==='available'&&isStillImage(state.detail))openImage?.({assetId:state.detail.id,name:state.detail.file});
   if(action==='create-image-settings'&&openImageSettings){
    const settings=reusableImageSettings(state.detail);
    if(settings)await openImageSettings({assetId:state.detail.id,name:state.detail.file,generation:{version:1,kind:'image',settings}});
   }
  if(action==='create-video'&&state.detail?.availability==='available'&&isStillImage(state.detail))openVideo?.({assetId:state.detail.id,name:state.detail.file});
  if(action==='create-video-settings'&&openVideoSettings){
   const generation=reusableVideoGeneration(state.detail);
   if(generation)await openVideoSettings({assetId:state.detail.id,name:state.detail.file,environmentId:generation.environmentId,promptId:generation.promptId,fileIndex:generation.fileIndex,settings:structuredClone(generation.settings)});
  }
  if(action==='edit-video'&&state.detail?.availability==='available'&&isGalleryVideo(state.detail))await openVideoEdit?.({assetId:state.detail.id,name:state.detail.file});
  if(action==='motion'&&state.detail?.availability==='available')await openMotion?.({assetId:state.detail.id,name:state.detail.file,mediaType:isGalleryVideo(state.detail)?'video':'image',asset:state.detail});
  if(action==='send-video'&&state.detail?.availability==='available'&&isGalleryVideo(state.detail))await sendVideo?.({assetId:state.detail.id,name:state.detail.file,mediaType:'video'});
  if(action==='voice-tts'&&state.detail?.metadata?.voice?.settings)await openVoice?.({settings:state.detail.metadata.voice.settings,referenceSource:state.detail.metadata.voice.referenceSource||state.detail.metadata.voice.source||null,kind:'tts',title:state.detail.metadata.audio?.title||state.detail.file,sourceReference:{type:'gallery',id:state.detail.id}});
 if(action==='voice-stt'&&state.detail?.availability==='available')await openVoice?.({kind:'stt',source:{assetId:state.detail.id,name:state.detail.file},title:state.detail.file});
 if(action==='radio'&&state.detail?.metadata?.radio?.settings)await openRadio?.({settings:state.detail.metadata.radio.settings,title:state.detail.metadata.audio?.title||state.detail.file||state.detail.name,sourceReference:{type:'gallery',id:state.detail.id}});
  if(action==='music'&&!state.detail?.metadata?.radio?.settings&&state.detail?.metadata?.music?.settings)await openMusic?.({settings:state.detail.metadata.music.settings,sourceReference:{type:'gallery',id:state.detail.id}});
  if(action==='create-music-video'&&state.detail?.availability==='available'&&isGalleryAudio(state.detail))await openMusicVideo?.({assetId:state.detail.id});
  if(action==='music-video-work'&&musicVideoWorkId(state.detail))await openMusicVideoWork?.(musicVideoWorkId(state.detail));
  if(action==='prompt'||action==='original-prompt'||action==='recorded-prompt'){
   const metadata=action==='recorded-prompt'?galleryGenerationDisplay(state.detail).recorded:action==='original-prompt'?(state.detail.originalMetadata||state.detail.metadata):state.detail.metadata;
   if(metadata)openPrompt?.({positive:metadata.positive,negative:metadata.negative,source:state.detail.file,sourceReference:{type:'gallery',id:state.detail.id}});
  }
  if(action==='model')openModel?.(value,{origin:origin?.querySelector?.('img')||origin?.closest?.('.gallery-relation')?.querySelector?.('.gallery-model-preview')||origin,fromDetail:true});
  if(action==='remote-model'&&/^[1-9]\d*$/.test(value))openSearch?.('version:'+value);
  if(action==='workflow'||action==='graph')openWorkflow?.({name:state.detail.name,workflow:action==='workflow'?state.detail.metadata.workflow:state.detail.metadata.promptGraph,format:action==='workflow'?'comfy-ui':'comfy-api',source:{type:'gallery',id:state.detail.id}});
  if(action==='metadata-workflow'&&hasMetadataWorkflow(state.detail))openMetadataWorkflow?.(createMetadataWorkflowDraft(state.detail,{models:metadataWorkflowModels(state.detail)}));
  if(action==='studio'&&isStillImage(state.detail))openStudio?.({imageIds:[state.detail.id],source:'gallery',positive:state.detail.metadata.positive,negative:state.detail.metadata.negative});
  if(action==='resolve'){state.busy=true;redraw();try{await inspect(state.selected,true);}finally{state.busy=false;redraw();}}
  if(action==='export'){const data={image:{id:state.detail.id,file:state.detail.file},generation:state.detail.metadata,localEdits:state.detail.annotation};const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download=state.detail.name+'.metadata.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
  if(action==='clean-copy')await cleanCopy();
  if(action==='edit'){state.edit=true;state.editDraft={positive:state.detail.metadata.positive,negative:state.detail.metadata.negative,notes:state.detail.annotation.notes||''};redraw();}
  if(action==='cancel-edit'){state.edit=false;redraw();}
  if(action==='reset-edit'){
   const id=state.selected,epoch=active;if(tags.isPending(id)||annotationResets.has(id))return;
   annotationResets.set(id,epoch);redrawDetailBackground();
   try{const detail=await api('/api/gallery/images/'+enc(id)+'/annotation','POST',{reset:true});if(!root||epoch!==active)return;detailSnapshots.delete(id);tags.reset(id);
    if(root&&epoch===active&&state.selected===id){quietDetailSeq++;detailRefreshKey='';state.detail=detail;state.edit=false;}
   }finally{if(annotationResets.get(id)===epoch)annotationResets.delete(id);if(root&&epoch===active)redraw();}
  }
  if(action==='new-collection'){state.newCollection=true;redraw();}
  if(action==='delete-collection'&&confirm(tr('deleteCollectionHelp'))){await api('/api/gallery/collections/'+enc(value),'DELETE',{});if(state.collectionId===value)state.collectionId='';await refresh();}
 }catch(e){if(e.name!=='AbortError'){if(state.selected)state.detailError=e.message;else state.error=e.message;redraw();if(root&&actionEpoch===active&&['batch-favorite','batch-collection','reset-edit','delete-collection'].includes(action))toast(e.message,{kind:'error'});}}}
 async function handleSubmit(event){
  const form=event.target;event.preventDefault();
  if(form.hasAttribute('data-g-tags-form')){await tags.submit(form);return;}
  if(form.hasAttribute('data-g-source-form')){await registerSources();return;}
  const data=Object.fromEntries(new FormData(form)),id=state.selected,epoch=active;
  try{
   if(form.hasAttribute('data-g-edit')){
    if(annotationResets.has(id))return;
    const detail=await api('/api/gallery/images/'+enc(id)+'/annotation','POST',data);detailSnapshots.delete(id);
    if(!root||epoch!==active||state.selected!==id)return;
    state.detail={...state.detail,metadata:{...state.detail.metadata,positive:detail.metadata.positive,negative:detail.metadata.negative},annotation:{...state.detail.annotation,...Object.fromEntries(['positive','negative','notes'].filter(key=>Object.hasOwn(detail.annotation,key)).map(key=>[key,detail.annotation[key]]))}};
    state.edit=false;toast(tr('saved'),{kind:'success'});
   }
   if(form.hasAttribute('data-g-collection-form')){await api('/api/gallery/collections','POST',{name:data.name});state.newCollection=false;await refresh();}
  }catch(error){if(root&&epoch===active&&error.name!=='AbortError'){if(id&&state.selected===id){state.detailError=error.message;toast(error.message,{kind:'error'});}else if(!id){state.error=error.message;toast(error.message,{kind:'error'});}}}
  finally{state.busy=false;if(root&&epoch===active)redraw();}
 }
 function mount(node){unmount();root=node;justified.mount(node);active++;events=new AbortController();const options={signal:events.signal};navigationPanel.mount(root,options);root.addEventListener('scroll',()=>audioWaveforms.sync(),{...options,capture:true,passive:true});root.addEventListener('scroll',stripScroll,{...options,capture:true,passive:true});root.addEventListener('wheel',stripWheel,{...options,passive:false});for(const event of ['pause','play','ended'])root.addEventListener(event,syncAudioButtons,{...options,capture:true});
  // When a sound in the player ends, the next one in the list plays.
  root.addEventListener('ended',event=>{if(!event.target?.matches?.('.gallery-audio-quick audio'))return;const current=state.quickId||state.items[0]?.id,next=state.items[state.items.findIndex(item=>item.id===current)+1];if(!next||next.availability!=='available')return;void quickView(next.id).then(()=>root?.querySelector('.gallery-audio-quick audio')?.play().catch(()=>{}));},{...options,capture:true});(root.ownerDocument||globalThis.document)?.addEventListener?.('visibilitychange',visibilityChanged,options);bindAssetMoveDrag(root,{...options,cardSelector:'[data-g-card]',idAttribute:'data-g-card',getItems:()=>state.items,getSelection:()=>state.selectedIds,kind:'image',openMove:(items,destination)=>assetMove.open(items,destination)});root.addEventListener('error',handleRelatedPreviewError,{...options,capture:true});root.addEventListener('click',e=>{if(state.filtersOpen&&!e.target.closest?.('.gallery-filters,[data-g-action="filters"]'))closeFilters();const more=e.target.closest?.('[data-g-quick-more]');if(more){const prompt=more.parentElement?.querySelector('[data-g-quick-prompt]'),open=!prompt?.hasAttribute('data-open');prompt?.toggleAttribute('data-open',open);more.textContent=getLocale()==='ko'?(open?'접기':'전체 보기'):(open?'Show less':'Show all');return;}const close=e.target.closest?.('[data-asset-close]');if(close){closeDetail();return;}const b=e.target.closest?.('[data-g-action]');if(b&&(e.ctrlKey||e.metaKey||e.shiftKey)&&['quick-view','inspect'].includes(b.dataset.gAction)&&b.dataset.value&&!state.selected){e.preventDefault();state.selectionMode=true;toggleSelected(b.dataset.value);return;}if(b){action(b.dataset.gAction,b.dataset.value||'',b);return;}const row=!state.selectionMode&&!e.target.closest?.('input,label,a,button')&&e.target.closest?.('.gallery-audio-card[data-g-card]');if(row)action('audio-select',row.dataset.gCard,row);},options);root.addEventListener('dblclick',e=>{const cover=!state.selectionMode&&e.target.closest?.('.gallery-grid.justified>[data-g-card] .gallery-cover');if(cover&&!docked()){e.preventDefault();void action('inspect',cover.closest('[data-g-card]').dataset.gCard,cover);return;}const row=!state.selectionMode&&!e.target.closest?.('input,label,a,button,[data-g-action]')&&e.target.closest?.('.gallery-audio-card[data-g-card]');if(row){window.getSelection?.()?.removeAllRanges?.();action('audio-play',row.dataset.gCard,row);}},options);bindAudioStage(root,options);for(const type of ['play','pause','ended'])root.addEventListener(type,event=>{if(event.target.tagName==='AUDIO')queueMicrotask(syncAudioButtons);},{...options,capture:true});root.addEventListener('play',event=>{if(event.target.tagName==='AUDIO')for(const audio of root.querySelectorAll('audio'))if(audio!==event.target)audio.pause();},{...options,capture:true});root.addEventListener('error',event=>{if(event.target.tagName==='AUDIO'){const note=event.target.parentElement.querySelector('[data-audio-error]');if(note)note.hidden=false;}},{...options,capture:true});root.addEventListener('input',handleInput,options);root.addEventListener('toggle',toggleRawFields,{...options,capture:true});root.addEventListener('change',async e=>{if(e.target.dataset.assetFolderSort===assetLeaf){folderSort.set(e.target.value);redrawBackground();return;}if(e.target.dataset.gSourceSelect){if(state.sourceBusy)return;setSourceSelected(e.target.dataset.gSourceSelect,e.target.checked);redraw();root.querySelector('[data-g-source-select='+JSON.stringify(e.target.dataset.gSourceSelect)+']')?.focus();return;}if(e.target.dataset.gSelectImage){const id=e.target.dataset.gSelectImage;toggleSelected(id);root.querySelector('[data-g-select-image='+JSON.stringify(id)+']')?.focus();return;}if(e.target.hasAttribute('data-g-bulk-collection')){state.bulkCollection=e.target.value;redraw();return;}if(e.target.dataset.gWatch){await sourceAction(e.target.dataset.gWatch,'watch',e.target.checked);return;}if(e.target.dataset.gSelect&&!textFilterKeys.includes(e.target.dataset.gSelect)){if(fixedMediaType&&e.target.dataset.gSelect==='mediaType')return;state[e.target.dataset.gSelect]=e.target.value;if(filterKeys.includes(e.target.dataset.gSelect)){const clear=root?.querySelector('[data-g-action="clear-filters"]');if(clear)clear.disabled=!activeFilterCount();updateFilterCount();}filter();}if(e.target.dataset.gMembership&&state.detail){const id=state.selected,epoch=active,ids=[...root.querySelectorAll('[data-g-membership]:checked')].map(i=>i.dataset.gMembership);try{const result=await api('/api/gallery/images/'+enc(id)+'/collections','POST',{ids});if(!root||epoch!==active||state.selected!==id)return;state.detail.collections=result.collections;toast(tr('saved'),{kind:'success'});}catch(error){if(root&&epoch===active&&state.selected===id&&error.name!=='AbortError'){state.detailError=error.message;redraw();toast(error.message,{kind:'error'});}}}},options);root.addEventListener('submit',handleSubmit,options);root.addEventListener('error',e=>{if(e.target.tagName==='IMG'&&!e.target.classList.contains('icon')){e.target.hidden=true;const sibling=e.target.parentElement.querySelector('.gallery-image-error');if(sibling)sibling.hidden=false;}},{...options,capture:true});(root.ownerDocument||globalThis.document)?.addEventListener?.('keydown',e=>{if(e.defaultPrevented||!root?.isConnected||state.selected||state.preview||state.manage||state.issuesOpen||state.newCollection||/INPUT|TEXTAREA|SELECT/.test(e.target?.tagName||'')||e.target?.isContentEditable||e.target?.closest?.('dialog,[role=dialog]'))return;if(e.key==='Escape'&&state.filtersOpen){e.preventDefault();closeFilters();root.querySelector('[data-g-action="filters"]')?.focus?.();return;}if(e.key==='Escape'&&state.selectionMode){const menu=root.querySelector('.gallery-select-menu[open]');e.preventDefault();if(menu){menu.open=false;return;}state.selectionMode=false;state.selectedIds.clear();redraw();return;}if((e.key==='ArrowLeft'||e.key==='ArrowRight')&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&!e.shiftKey&&fixedMediaType!=='audio'&&state.quickId&&!state.selectionMode&&!['VIDEO','AUDIO'].includes(e.target?.tagName)){e.preventDefault();void action(e.key==='ArrowLeft'?'quick-prev':'quick-next','');return;}
if(e.key==='/'&&!e.ctrlKey&&!e.metaKey&&!e.altKey){const search=root.querySelector('[data-g-search]');if(search&&search.getClientRects().length){e.preventDefault();search.focus();search.select?.();}}},options);root.addEventListener('keydown',e=>{if(e.key==='Enter'&&e.target.hasAttribute?.('data-g-directory-path')){e.preventDefault();action('browse-path','');return;}if(e.key==='Enter'&&e.target.hasAttribute?.('data-g-path')){e.preventDefault();action('add-source-selection','');return;}if(!state.selected||state.preview||state.manage||state.issuesOpen||state.newCollection||/INPUT|TEXTAREA|SELECT/.test(e.target.tagName))return;if(['VIDEO','AUDIO'].includes(e.target.tagName))return;if(e.key==='Escape'){e.preventDefault();closeDetail();return;}if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();action(e.key==='ArrowLeft'?'previous':'next','');}},options);refresh();if(pendingOpen){const next=pendingOpen;pendingOpen=null;inspect(next.id,false,next.options);}else queueMicrotask(restoreBrowser);}
 function unmount(){justified.dispose();{const crumb=(root?.ownerDocument||globalThis.document)?.getElementById?.('breadcrumb');if(crumb)delete crumb.dataset.galleryCount;}audioWaveforms.dispose();state.typeFacetsLoading=false;tags.dispose();annotationResets.clear();for(const audio of root?.querySelectorAll('audio')||[])audio.pause();assetDelete.close();assetRecordRemoval.close();assetMove.close();filenameLookup.stop();modelSearch.close();rememberDetail();if(root&&!state.selected)rememberBrowser();motion.dispose();videos.dispose();previewLoader.dispose({retainReady:true});detailReadToken=0;comparisonControl.dispose();rawOpen=false;rawValue=null;rawText='';active++;events?.abort();events=null;clearTimeout(timer);clearTimeout(queryTimer);for(const request of requests)request.abort();requests.clear();root?.querySelectorAll('dialog[open]').forEach(d=>d.close());root=null;state.selected='';state.detail=null;state.manage=false;state.browse=false;state.sourceBusy=false;state.sourceActions.clear();state.removeSource='';state.preview=false;state.comparison=null;state.newCollection=false;state.edit=false;state.issuesOpen=false;state.issuesLoading=false;issuesSequence++;}
 function open(id,options={}){const next=typeof id==='string'?id:id?.id||'';if(!next)return;pendingOpen={id:next,options};if(options.navigate!==false)navigate('assets',assetLeaf);if(root&&pendingOpen){const request=pendingOpen;pendingOpen=null;return inspect(request.id,false,request.options);}}
 return{render,mount,unmount,open,closeDetail,hasDetail:()=>Boolean(state.selected)};
}
