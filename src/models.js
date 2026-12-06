import { t } from './i18n.js';
import { serverMessage } from './api-messages.js';
import { classifyModelFamily } from './model-families.js';
import { createModelFileActions } from './model-actions.js';
import { createAssetDelete } from './asset-delete.js';
import { createAssetMove } from './asset-move.js';
import { createAssetRecordRemoval } from './asset-record-remove.js';
import { bindAssetMoveDrag } from './asset-operations.js';
import { createModelProvenance } from './model-provenance.js';
import { createModelDownloadDialog } from './model-download.js';
import { createAssetDetailMotion, patchAssetDetail, assetDetailScrollSelectors } from './asset-detail.js';
import { isSourceRunning, sourceProgress, isCivitaiSourceRunning, civitaiSourceProgress, renderSourceProgress, createCivitaiProgressDismissal, createLocalProgressDismissal } from './asset-progress.js';
import { patchAssetCards, patchAssetMedia } from './asset-dom.js';
import { createAssetVideos } from './asset-video.js';
import { renderFolderBrowserEntry } from './folder-browser.js';
import { handleRelatedPreviewError } from './related-assets.js';
import { isMotionReduced } from './motion.js';
import { createModelsPresentation, MODEL_CLASSIFICATION_PURPOSES } from './models-presentation.js';
import { createModelsListView } from './models-list-view.js';
import { createAssetNavigationPanel } from './asset-navigation-panel.js';
import { createAssetFolderSort } from './asset-folder-sort.js';
import { modelFolderAncestorKeys } from './models-folder-tree.js';
import { createModelsDetailView } from './models-detail-view.js';
import { isModelPackage, canManageModelFile, canSelectModelFile } from './model-package-view.js';

export function createModels({ icon = () => '', escapeHtml, toast = () => {}, navigate = () => {}, openPrompt = () => {}, openGallery, openLora = () => {}, onDetailChange = () => {}, getLibraryScope = () => 'all' }) {
  const state = {
    sources: [], sourcesLoaded: false, sourceError: '', sourceLoading: false,
    items: [], total: 0, facets: { total: null, purposes: [], groups: [], bases: [], statuses: [], familyGroups: [], folders: [] }, listLoading: false, listError: '', listRetry: 'refresh',
    query: '', purpose: 'all', group: 'all', sourceId: 'all', folder: '', expandedModelFolders: new Set(), collapsedDrives: new Set(), status: 'all', metadata: 'all', base: 'all', sort: 'recent', rangeLimit: 60, limit: 60, scope: 'classification', view: 'large', collapsedGroups: new Set(['checkpoints', 'diffusion', 'loras', 'other']), detailTab: 'overview',
    selected: '', quickView: false, detail: null, detailLoading: false, detailError: '', previewOpen: false, syncJob: null, selectionMode:false, selectedIds:new Set(),
    classification: null, classificationDraft: '', classificationPurposeDraft: null, classificationLoading: false, classificationSaving: false, classificationError: '', classificationStale: false,
    removeRecord: '', recordBusy: false, recordError: '',
    related: null, relatedLoading: false, relatedError: '', previewChoice: null, openingPreview: null,
    manageOpen: false, folderPath: '', selectedFolders: [], folderResults: [], registerAutoSync: true, sourceBusy: false, sourceActionError: '', removeSource: '', expandedSources: new Set(),
    civitaiConfigured: null, civitaiStatusLoading: false, civitaiStatusError: false, civitaiReturned: false,
    browserOpen: false, browseInput: '', directory: null, directoryLoading: false, directoryError: '',
    failuresOpen: false, failuresLoading: false, failureItems: [], failureTotal: 0, failureSource: '', failureError: '',
    hashPending: new Set(), brokenPreviews: new Set(), originalPreviewFailed: new Set(),
  };
  const presentation = createModelsPresentation({ state, icon, escapeHtml });
  const { esc, tr, text, locale, ct, button, alert, formatDate, idPath, isVideo, modelTitle } = presentation;
  let root = null;
  let events = null;
  let epoch = 0;
  let sourceSequence = 0;
  let civitaiStatusSequence = 0;
  let listSequence = 0;
  let listRequest = null;
  let appendRequest = null;
  let detailSequence = 0;
  let classificationSequence = 0;
  let relatedSequence = 0;
  let relatedRequest = null;
  let relatedTimer = null;
  let closeSequence = 0;
  let pendingEnter = false;
  let listPosition = null;
  let directorySequence = 0;
  let failureSequence = 0;
  let pollTimer = null;
  let queryTimer = null;
  let polling = false;
  let refreshing = false;
  let composingQuery = false;
  let quickOrigin = null;
  const requests = new Set();
  const detailData = value => value?.item || value?.model || value;
  const fileActions=createModelFileActions({escapeHtml:esc,toast,onApplied:()=>reload()});
  async function assetsChanged(assets){if(!root)return;for(const asset of assets)state.selectedIds.delete(asset.id);if(assets.some(asset=>asset.id===state.selected))await closeDetail();if(root)await reload();}
  const assetDelete=createAssetDelete({escapeHtml:esc,toast,onApplied:assetsChanged});
  const assetMove=createAssetMove({escapeHtml:esc,toast,onApplied:assetsChanged});
  async function recordsChanged(assets){
    if(!root)return;
    const token=epoch,removed=new Set(assets.map(asset=>asset.id));
    // An older list or lazy-load response must not restore removed records.
    ++listSequence;listRequest?.controller.abort();listRequest=null;appendRequest=null;
    const retained=state.items.filter(item=>!removed.has(item.id));
    state.total=Math.max(0,state.total-(state.items.length-retained.length));state.items=retained;
    for(const id of removed){state.selectedIds.delete(id);state.hashPending.delete(id);}
    if(removed.has(state.removeRecord)){state.removeRecord='';state.recordError='';}
    if(removed.has(state.selected))await closeDetail({replace:true});
    if(active(token))await reload();
  }
  const assetRecordRemoval=createAssetRecordRemoval({request:(path,method,body)=>api(path,{method,body}),recordPath:id=>'/api/models/'+encodeURIComponent(id)+'/record',escapeHtml:esc,toast,onApplied:recordsChanged});
  const provenance=createModelProvenance({getItem:()=>state.detail,onChange:()=>refresh(),onApplied:async id=>{if(root&&state.selected===id){await loadDetail(id,{quiet:true});if(root)await loadModels({quiet:true});}},openModel:id=>open(id),toast,request:(path,method,body)=>api(path,{method,body})});
  const selectedAssets=()=>state.items.filter(item=>canSelectModelFile(item)&&state.selectedIds.has(item.id)).map(item=>({...item,kind:'model'}));
  const selectionAvailable=()=>state.selectedIds.size>0&&selectedAssets().length===state.selectedIds.size&&selectedAssets().every(item=>item.availability==='available'&&!item.remoteOnly);
  const selectionMissing=()=>state.selectedIds.size>0&&selectedAssets().length===state.selectedIds.size&&selectedAssets().every(item=>item.availability==='missing'&&!item.remoteOnly);
  function toggleSelected(id){if(!canSelectModelFile(state.items.find(item=>item.id===id)))return;if(state.selectedIds.has(id))state.selectedIds.delete(id);else if(state.selectedIds.size<500)state.selectedIds.add(id);else toast(ct('Select at most 500 files.','최대 500개 파일을 선택할 수 있습니다.'));refresh();}
  const modelDownloads=createModelDownloadDialog({escapeHtml:esc,toast,navigate,openOwned:id=>open(id)});
  const motion=createAssetDetailMotion({getRoot:()=>root});
  const videos=createAssetVideos({getRoot:()=>root});
  const syncSummary = createCivitaiProgressDismissal();
  const localSummary = createLocalProgressDismissal({ storageKey: 'awiw.models.dismissed-local-summary.v1' });
  const navigation = createAssetNavigationPanel({ key: 'models', externalResize: true });
  const folderSort = createAssetFolderSort({ key: 'models' });
  const {renderBrowser} = createModelsListView({state, presentation, icon, selectionAvailable, selectionMissing, failureButton, localSummary, syncSummary, navigation, folderSort, isStaged, stage:()=>detailContent(), toTop:toTopButton});
  const {detailContent, fullPreview, metadataEntries, computedHashes, exampleImages, canSendLora} = createModelsDetailView({state, presentation, icon, provenance, openGallery, isStaged});
  // Wide screens: an opened model becomes a stage above the list, which folds
  // into a film strip along the bottom. Every visible card glides from where it
  // was to where it lands (transform only); the stage opens from the quick
  // preview's edge and its parts draw in one after another.
  function isStaged(){
    if(!state.selected||state.quickView||globalThis.document?.documentElement?.dataset?.uiViewport!=='wide')return false;
    return !isModelPackage(state.detail||state.items.find(item=>item.id===state.selected));
  }
  const stageEase='cubic-bezier(.2,.9,.25,1)';
  const stageCards=()=>[...(root?.querySelectorAll('.asset-grid>[data-model-card]')||[])];
  function centerStageCard(){
    const scroller=root?.querySelector('.model-browser-view .asset-library-scroll'),id=state.selected;if(!scroller||!id)return;
    const card=stageCards().find(node=>node.dataset.modelCard===id);if(!card)return;
    const area=scroller.getBoundingClientRect(),rect=card.getBoundingClientRect();
    if(root.querySelector('.model-browser-view .asset-browser')?.dataset.modelDocked==='true')scroller.scrollLeft+=rect.left-area.left-(area.width-rect.width)/2;
    else scroller.scrollTop+=rect.top-area.top-(area.height-rect.height)/2;
  }
  function stageFlip(apply,opening){
    const scrollerOf=()=>root?.querySelector('.model-browser-view .asset-library-scroll');
    if(!root||isMotionReduced()||typeof Element==='undefined'||typeof Element.prototype.animate!=='function'){apply();centerStageCard();return;}
    const inside=(rect,area)=>area&&rect.right>area.left&&rect.left<area.right&&rect.bottom>area.top&&rect.top<area.bottom;
    const area=scrollerOf()?.getBoundingClientRect(),before=new Map();
    for(const card of stageCards()){const rect=card.getBoundingClientRect();if(inside(rect,area))before.set(card.dataset.modelCard,rect);}
    const panel=(root.querySelector('.model-dock')||root.querySelector('[data-model-quick]'))?.getBoundingClientRect();
    apply();centerStageCard();
    const now=scrollerOf()?.getBoundingClientRect();
    for(const card of stageCards()){
      const rect=card.getBoundingClientRect();if(!inside(rect,now))continue;const from=before.get(card.dataset.modelCard);
      if(from){const dx=from.left-rect.left,dy=from.top-rect.top,sx=from.width/rect.width,sy=from.height/rect.height;
        if(Math.abs(dx)>.5||Math.abs(dy)>.5||Math.abs(sx-1)>.005)card.animate([{transformOrigin:'0 0',transform:`translate(${dx}px,${dy}px) scale(${sx},${sy})`},{transformOrigin:'0 0',transform:'none'}],{duration:580,easing:stageEase});}
      else card.animate([{opacity:0,transform:'scale(.9)'},{opacity:1,transform:'none'}],{duration:420,delay:120,easing:stageEase,fill:'backwards'});
    }
    if(!panel)return;
    if(opening){const dock=root.querySelector('.model-dock');if(!dock)return;const rect=dock.getBoundingClientRect(),cut=Math.max(0,panel.left-rect.left);
      dock.animate([{clipPath:`inset(0px 0px 0px ${cut}px)`},{clipPath:'inset(0px 0px 0px 0px)'}],{duration:580,easing:stageEase});
      stageParts().forEach((part,index)=>part.animate([{opacity:0,transform:'translateY(16px)'},{opacity:1,transform:'none'}],{duration:480,delay:180+Math.min(index,14)*45,easing:stageEase,fill:'backwards'}));}
    else{const quick=root.querySelector('[data-model-quick]');if(!quick)return;const rect=quick.getBoundingClientRect();
      quick.animate([{opacity:0,transform:`translateX(${Math.min(160,panel.left-rect.left)}px)`},{opacity:1,transform:'none'}],{duration:520,delay:80,easing:stageEase,fill:'backwards'});}
  }
  function stageParts(){return [...(root?.querySelectorAll('.model-dock :is(.asset-detail-heading,.asset-detail-toolbar,.gallery-hero,.model-example-section,[data-gallery-detail-tab=generation] .gallery-generation>*,.gallery-dock-tile,.model-stage-related>.gallery-section-title,.model-related-grid>*)')||[])];}
  function stageSwapMotion(){
    if(!root||isMotionReduced()||typeof Element==='undefined'||typeof Element.prototype.animate!=='function')return;
    root.querySelector('.model-dock .gallery-stage-glow')?.animate([{opacity:0},{}],{duration:600,easing:'ease-out'});
    root.querySelector('.model-dock .gallery-hero')?.animate([{opacity:.35,transform:'scale(.985)'},{opacity:1,transform:'none'}],{duration:340,easing:stageEase});
    [...root.querySelectorAll('.model-dock :is(.asset-detail-content-body,.asset-detail-related-content)')].forEach((pane,index)=>pane.animate([{opacity:0,transform:'translateY(8px)'},{opacity:1,transform:'none'}],{duration:320,delay:index*50,easing:stageEase,fill:'backwards'}));
  }
  function keepStageCardVisible(){
    const scroller=root?.querySelector('.model-browser-view .asset-library-scroll'),card=stageCards().find(node=>node.dataset.modelCard===state.selected);if(!scroller||!card)return;
    const area=scroller.getBoundingClientRect(),rect=card.getBoundingClientRect();
    if(rect.left<area.left+40||rect.right>area.right-40)scroller.scrollBy({left:rect.left-area.left-(area.width-rect.width)/2,behavior:isMotionReduced()?'auto':'smooth'});
  }
  // Lists read their next page by themselves near the end (down in the grid,
  // sideways in the strip); a well-scrolled grid offers Back to top.
  let stripReading=false,topShown=false;
  function readNearEnd(){
    const scroller=root?.querySelector('.model-browser-view .asset-library-scroll');
    if(!scroller||!scroller.clientHeight||!scroller.clientWidth||stripReading||state.listLoading||state.listError||state.items.length>=state.total)return;
    const strip=root.querySelector('.model-browser-view .asset-browser')?.dataset.modelDocked==='true';
    if(strip?scroller.scrollLeft+scroller.clientWidth<scroller.scrollWidth-480:scroller.scrollTop+scroller.clientHeight<scroller.scrollHeight-Math.max(1400,scroller.clientHeight*2))return;
    stripReading=true;void loadMoreModels().finally(()=>{stripReading=false;globalThis.requestAnimationFrame?.(readNearEnd);});
  }
  function toTopButton(){const label=ct('Back to top','맨 위로');return '<button type="button" class="gallery-to-top" data-m-action="to-top" data-shown="'+topShown+'" aria-label="'+label+'" title="'+label+'"'+(topShown?'':' tabindex="-1" aria-hidden="true"')+'>'+icon('chevron-up')+'<span>'+label+'</span></button>';}
  function syncToTop(scroller){
    const shown=root?.querySelector('.model-browser-view .asset-browser')?.dataset.modelDocked!=='true'&&scroller.scrollTop>scroller.clientHeight*1.5;
    if(shown===topShown)return;topShown=shown;
    const button=root?.querySelector('.model-browser-view .gallery-to-top');if(!button)return;
    button.dataset.shown=String(shown);if(shown){button.removeAttribute('tabindex');button.removeAttribute('aria-hidden');}else{button.setAttribute('tabindex','-1');button.setAttribute('aria-hidden','true');}
  }
  function toTop(){
    const scroller=root?.querySelector('.model-browser-view .asset-library-scroll');if(!scroller)return;
    if(document.documentElement.dataset.motion==='reduced'){scroller.scrollTop=0;return;}
    const start=Math.min(scroller.scrollTop,scroller.clientHeight*2),began=performance.now(),duration=520;scroller.scrollTop=start;
    const step=now=>{const t=Math.min(1,(now-began)/duration);scroller.scrollTop=start*Math.pow(1-t,3);if(t<1)requestAnimationFrame(step);};requestAnimationFrame(step);
  }


  async function api(path, options = {}) {
    const controller = new AbortController(); requests.add(controller);
    const method = options.method || 'GET';
    try {
      const response = await fetch(path, {
        method, signal: options.signal ? AbortSignal.any([controller.signal, options.signal]) : controller.signal, cache: 'no-store',
        headers: method === 'GET' ? { Accept: 'application/json' } : { Accept: 'application/json', 'Content-Type': 'application/json', 'X-AWIW-Request': '1' },
        ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) throw Object.assign(new Error(serverMessage(data?.error?.message) || tr('requestFailed', { status: response.status })), { statusCode: response.status });
      if (data === null && response.status !== 204) throw new Error(tr('unreadableResponse'));
      return data;
    } finally { requests.delete(controller); }
  }
  const active = token => root && token === epoch;
  const isAbort = error => error?.name === 'AbortError';
  function updateExampleNavigation(){
    const strip=root?.querySelector('[data-m-example-strip]');if(!strip)return;
    const max=Math.max(0,strip.scrollWidth-strip.clientWidth);
    for(const button of root.querySelectorAll('[data-m-action="scroll-examples"]'))button.disabled=Number(button.dataset.value)<0?strip.scrollLeft<=1:strip.scrollLeft>=max-1;
  }
  function scrollExamples(direction){
    const strip=root?.querySelector('[data-m-example-strip]');if(!strip)return;
    const reduce=isMotionReduced();
    strip.scrollBy({left:direction*Math.max(66,strip.clientWidth-66),behavior:reduce?'instant':'smooth'});
  }
  function sourceCard(source) {
    if(source.readOnly||source.managed)return `<article class="model-source-card folder-source-card"><div class="model-source-row folder-source-row"><div class="model-source-identity folder-source-identity"><strong>${icon('folder')}${esc(source.name||source.path)}</strong><p class="model-path folder-source-path">${esc(source.path||'')}</p></div><div class="model-source-count folder-source-count"><strong>${Number(source.modelCount||0).toLocaleString(locale())}</strong></div><span class="model-source-state">${ct('Managed models','관리되는 모델')}</span>${source.manageRoute?.startsWith('#')?`<a class="button" href="${esc(source.manageRoute)}">${ct('Manage','관리')}</a>`:''}</div></article>`;
    const progress = sourceProgress(source), busy = isSourceRunning(source), paused = progress?.status === 'paused';
    const localStatus = paused ? 'paused' : busy ? 'scanning' : progress?.status === 'error' ? 'error' : ['idle','ready','error'].includes(source.status) ? source.status : 'unknown';
    const expanded = state.expandedSources.has(source.id), detailsId = `model-source-details-${source.id}`;
    return `<article class="model-source-card folder-source-card"><div class="model-source-row folder-source-row">
      <div class="model-source-identity folder-source-identity"><div class="model-source-name folder-source-name"><strong>${icon('folder')}${esc(source.name || source.path)}</strong><span class="model-source-watch-state ${source.watchError ? 'warning' : ''} folder-source-watch-state">${text(watchLabel(source))}</span></div><p class="model-path folder-source-path">${esc(source.path)}</p></div>
      <div class="model-source-count folder-source-count"><span class="model-source-mobile-label folder-source-mobile-label">${text('modelsList')}</span><strong>${Number(source.modelCount || 0).toLocaleString(locale())}</strong></div>
      <div class="model-source-local folder-source-local"><span class="model-source-mobile-label folder-source-mobile-label">${text('folderLocalScan')}</span><span class="model-source-state ${localStatus === 'error' ? 'warning' : ''} folder-source-state">${text(localStatus)}</span>${busy && progress?.phase ? `<small>${esc(t(`assetProgress.${progress.phase}`))}</small>` : ''}</div>
      <div class="model-source-remote folder-source-remote"><span class="model-source-mobile-label folder-source-mobile-label">Civitai</span>${sourceSyncSummary(source)}</div>
      <label class="model-sync-check model-source-auto folder-source-auto"><span class="model-source-mobile-label folder-source-mobile-label">${text('folderAutoSync')}</span><input type="checkbox" data-m-sync-source="${esc(source.id)}" ${sourceAutoSync(source) ? 'checked' : ''} ${state.sourceBusy ? 'disabled' : ''} aria-label="${text('autoSyncForFolder', { name: source.path || source.name })}"><span>${text(sourceAutoSync(source) ? 'folderAutoOn' : 'folderAutoOff')}</span></label>
      <button type="button" class="icon-button model-source-expand folder-source-expand" data-m-action="toggle-source-details" data-value="${esc(source.id)}" aria-expanded="${expanded}" aria-controls="${esc(detailsId)}" aria-label="${text(expanded ? 'hideFolderDetails' : 'showFolderDetails', { path: source.path || source.name })}" title="${text(expanded ? 'folderHideDetails' : 'folderShowDetails')}">${icon('chevron-right')}</button>
    </div><div class="model-source-details folder-source-details" id="${esc(detailsId)}" ${expanded ? '' : 'hidden'}>
      <p class="muted small">${text('lastScan', { date: formatDate(source.lastScanAt) })}</p><div class="model-source-progress folder-source-progress">${renderSourceProgress(source)}</div>
      ${source.error && source.error !== source.progress?.error ? alert(source.error) : ''}
      <section class="model-source-watch folder-source-watch"><label class="model-sync-check"><input type="checkbox" data-m-watch-source="${esc(source.id)}" ${source.watchEnabled ? 'checked' : ''} ${state.sourceBusy ? 'disabled' : ''} aria-label="${text('watchFolderLabel', { path: source.path || source.name })}"><span>${text('watchFolderChanges')}</span></label><p class="muted small">${text('watchFolderHelp')}</p>${alert(source.watchError)}</section>
      <div class="model-source-actions folder-source-actions"><div class="toolbar">${busy ? button(tr('pauseScan'), 'pause-source', source.id, '', state.sourceBusy) : paused ? button(tr('resumeScan'), 'resume-source', source.id, '', state.sourceBusy) : button(tr('rescanFolder'), 'scan-source', source.id, '', state.sourceBusy)}${button(tr('removeFolder'), 'request-remove', source.id, 'subtle', busy || state.sourceBusy)}</div>${sourceSyncControls(source)}</div>
      ${state.removeSource === source.id ? `<div class="model-notice"><strong>${text('removeQuestion')}</strong><p>${text('removeHint')}</p><div class="toolbar">${button(tr('cancel'), 'cancel-remove')}${button(tr('confirmRemove'), 'confirm-remove', source.id, '', state.sourceBusy)}</div></div>` : ''}
    </div></article>`;
  }
  const sourceAutoSync = source => !!(source.civitaiAutoSync ?? source.civitaiSync?.enabled);
  const watchLabel = source => !source.watchEnabled ? 'watchOff' : source.watchError || source.watchStatus === 'error' ? 'watchNeedsAttention' : ({ watching: 'watchActive', starting: 'watchStarting', waiting: 'watchWaiting', paused: 'watchPaused' })[source.watchStatus] || (source.watching ? 'watchActive' : 'watchStarting');
  function sourceSyncSummary(source) {
    const p = civitaiSourceProgress(source);
    if (!sourceAutoSync(source)) return `<span class="model-source-state muted folder-source-state">${text('folderSyncOff')}</span>`;
    const retrying = p?.status === 'waiting' && (p.retryAt || p.error);
    const status = retrying ? 'folderSyncRetry' : ({ running: 'folderSyncRunning', queued: 'folderSyncQueued', waiting: 'folderSyncWaiting', paused: 'folderSyncPaused', complete: 'folderSyncComplete', error: 'folderSyncIssues' })[p?.status] || 'folderSyncWaiting';
    const active = ['running', 'queued', 'waiting', 'paused'].includes(p?.status);
    const counts = active && p?.total != null ? `${p.completed.toLocaleString(locale())} / ${p.total.toLocaleString(locale())}` : p ? ['matched', 'noMatch', 'failed'].filter(key => p[key]).map(key => tr({ matched: 'folderMatched', noMatch: 'folderNoMatch', failed: 'folderFailed' }[key], { count: p[key].toLocaleString(locale()) })).join(' · ') : '';
    return `<span class="model-source-state ${retrying || p?.status === 'error' ? 'warning' : ''} folder-source-state">${text(status)}</span>${counts ? `<small>${esc(counts)}</small>` : ''}`;
  }
  function sourceSyncControls(source) {
    const progress = civitaiSourceProgress(source), enabled = sourceAutoSync(source);
    const canRetry = progress?.status === 'error' || progress?.status === 'waiting' && (progress.retryAt || progress.error);
    return `<div class="model-source-sync">${enabled ? `<div class="toolbar">${isCivitaiSourceRunning(source) ? button(tr('pauseCivitaiSync'), 'pause-civitai-source', source.id, 'small-button', state.sourceBusy) : progress?.status === 'paused' ? button(tr('resumeCivitaiSync'), 'resume-civitai-source', source.id, 'small-button', state.sourceBusy) : ''}${canRetry ? button(tr('retryCivitaiSync'), 'retry-civitai-source', source.id, 'small-button', state.sourceBusy) : ''}${failureButton(source.id)}</div>` : `<p class="muted small">${text('autoSyncOff')}</p>`}</div>`;
  }
  function failureCount(sourceId = '') { return state.sources.filter(source => !sourceId || source.id === sourceId).reduce((sum, source) => sum + (civitaiSourceProgress(source)?.failed || 0), 0); }
  function failureButton(sourceId = '') {
    const count = failureCount(sourceId);
    return count ? button(tr('viewSyncFailures', { count }), 'view-sync-failures', sourceId, 'small-button') : '';
  }
  function failureExplanation(item) {
    if (['identity-mismatch', 'hash-ambiguous'].includes(item.reasonCode) || /returned files do not identify one exact match for this hash/i.test(item.error || '')) return ['syncIdentityFailure', 'syncIdentityFailureHint'];
    if (item.phase === 'hashing') return ['syncHashFailure', 'syncHashFailureHint'];
    if (item.phase === 'thumbnail') return ['syncPreviewFailure', 'syncPreviewFailureHint'];
    return ['syncMetadataFailure', 'syncMetadataFailureHint'];
  }
  function failureDialog() {
    const source = state.sources.find(source => source.id === state.failureSource);
    return `<dialog class="model-failures-dialog" data-m-dialog="failures" aria-labelledby="model-failures-title"><div class="panel-title"><h2 id="model-failures-title">${text('syncFailuresTitle')}</h2>${button(icon('x'), 'close-sync-failures', '', 'icon-button', false, tr('closeSyncFailures'))}</div><div data-m-failures-content>${state.failuresOpen ? `<p class="muted small">${text('syncFailuresHelp')}</p>${source ? `<p class="model-path folder-source-path">${esc(source.name || source.path)}</p>` : ''}<div class="toolbar">${button(tr('refreshFailures'), 'refresh-sync-failures', '', 'small-button', state.failuresLoading)}<span class="muted small" role="status">${state.failuresLoading && !state.failureItems.length ? text('loadingSyncFailures') : text('loadedSyncFailures', { count: state.failureItems.length, total: state.failureTotal })}</span></div>${alert(state.failureError)}<div class="model-sync-failures-list" aria-busy="${state.failuresLoading}">${state.failureItems.map(item => {
      const [reason, hint] = failureExplanation(item), phase = { hashing: 'failureStageHash', metadata: 'failureStageMetadata', thumbnail: 'failureStagePreview' }[item.phase] || 'failureStageSync';
      return `<article class="model-sync-failure"><div class="model-sync-failure-heading"><h3>${esc(item.file)}</h3><span class="status-pill warning">${text(phase)}</span></div><p class="model-sync-failure-source">${esc(item.sourceName)}${item.updatedAt ? ' · ' + esc(formatDate(item.updatedAt)) : ''}</p><p>${text(reason)}</p><p class="model-sync-failure-hint">${text(hint)}</p><div class="toolbar">${button(tr('reviewFailedModel'),'review-sync-model',item.assetId,'small-button')}${button(tr('failureSyncControls'),'failure-sync-controls','','small-button subtle')}</div><details data-m-failure-detail="${esc(item.assetId)}"><summary>${text('failureTechnicalDetails')}</summary><pre>${esc(item.error || tr('failureNoReason'))}</pre></details></article>`;
    }).join('')}</div>${!state.failuresLoading && !state.failureError && !state.failureItems.length ? `<p class="muted">${text('noSyncFailures')}</p>` : ''}${state.failureItems.length < state.failureTotal ? `<div class="toolbar model-sync-failure-more">${button(tr('loadMore'), 'more-sync-failures', '', '', state.failuresLoading)}</div>` : ''}` : ''}</div></dialog>`;
  }
  async function loadFailures({ append = false } = {}) {
    if (state.failuresLoading) return;
    const token = epoch, sequence = ++failureSequence, offset = append ? state.failureItems.length : 0;
    state.failuresLoading = true; state.failureError = ''; refresh();
    try {
      const query = new URLSearchParams({ offset: String(offset), limit: '50' });
      if (state.failureSource) query.set('sourceId', state.failureSource);
      const data = await api('/api/civitai/source-sync/failures?' + query);
      if (!active(token) || sequence !== failureSequence || !state.failuresOpen) return;
      if (!Array.isArray(data.items) || !Number.isFinite(data.total)) throw new Error(tr('invalidSyncFailures'));
      state.failureItems = append ? [...new Map([...state.failureItems, ...data.items].map(item => [item.assetId, item])).values()] : data.items;
      state.failureTotal = data.total;
    } catch (error) { if (active(token) && sequence === failureSequence && !isAbort(error)) state.failureError = error.message; }
    finally { if (active(token) && sequence === failureSequence) { state.failuresLoading = false; refresh(); } }
  }
  function openFailures(sourceId = '') {
    if (!root) return;
    ++failureSequence; Object.assign(state, { failuresOpen: true, failuresLoading: false, failureItems: [], failureTotal: 0, failureSource: sourceId, failureError: '' });
    return loadFailures();
  }
  const civitaiAccessFailure = () => state.sources.some(source => isCivitaiAccessFailure(civitaiSourceProgress(source)));
  function isCivitaiAccessFailure(progress) {
    return [401,403].includes(progress?.errorCode) || progress?.error === 'Civitai refused this request. Check the API key and resource access.';
  }
  function civitaiConnectionGuidance({accessFailure=civitaiAccessFailure()}={}) {
    const status = state.civitaiStatusLoading ? 'civitaiKeyChecking' : state.civitaiStatusError ? 'civitaiKeyCheckFailed' : state.civitaiConfigured === true ? 'civitaiKeySaved' : state.civitaiConfigured === false ? 'civitaiKeyMissing' : 'civitaiKeyUnknown';
    return `<section class="model-notice model-civitai-guidance" aria-label="${text('civitaiConnectionTitle')}"><h4>${text('civitaiConnectionTitle')}</h4><p>${text('civitaiRegistrationKeyHelp')}</p><p role="status">${text(status)}</p>${accessFailure?`<p class="warning">${text('civitaiAccessHelp')}</p>`:''}${state.civitaiReturned?`<p>${text('civitaiReturnHelp')}</p>`:''}<div class="toolbar">${button(tr('civitaiOpenSettings'),'civitai-settings','','small-button',state.sourceBusy)}${state.civitaiStatusError?button(tr('civitaiRetryStatus'),'civitai-key-status','','small-button',state.civitaiStatusLoading||state.sourceBusy):''}</div></section>`;
  }
  async function loadCivitaiStatus() {
    if(state.civitaiStatusLoading)return;
    const token=epoch,sequence=++civitaiStatusSequence;
    state.civitaiConfigured=null;state.civitaiStatusLoading=true;state.civitaiStatusError=false;refresh();
    try {
      const result=await api('/api/settings/civitai');
      if(!active(token)||sequence!==civitaiStatusSequence)return;
      if(typeof result?.configured!=='boolean')throw new Error();
      state.civitaiConfigured=result.configured;
    } catch(error) {
      if(active(token)&&sequence===civitaiStatusSequence&&!isAbort(error))state.civitaiStatusError=true;
    } finally {
      if(active(token)&&sequence===civitaiStatusSequence){state.civitaiStatusLoading=false;refresh();}
    }
  }
  function openSyncStatus(){if(!root)return;state.manageOpen=true;state.sourceActionError='';refresh();void loadCivitaiStatus();root.querySelector('[data-m-sync-heading]')?.focus();}
  function folderSyncSettings() {
    return `<section class="model-sync-settings" aria-label="${text('folderCivitaiSync')}"><div><h3 tabindex="-1" data-m-sync-heading>${text('folderCivitaiSync')}</h3><p class="muted small">${text('folderSyncHelp')}</p></div><div class="toolbar">${button(tr('syncVisiblePage'), 'sync-page', '', 'subtle small-button', !!state.syncJob || !state.items.length)}${failureButton()}</div></section>${civitaiConnectionGuidance()}`;
  }
  function folderSummary() {
    return `<span>${text('localLibrary', { count: state.sources.length })}</span><span>${text('modelCount', { count: state.sources.reduce((sum, source) => sum + Number(source.modelCount || 0), 0).toLocaleString(locale()) })}</span><span>${text('folderAutoEnabled', { count: state.sources.filter(sourceAutoSync).length })}</span>`;
  }
  function sourceList() {
    return state.sources.length ? [...state.sources].sort((a, b) => String(a.path || '').localeCompare(String(b.path || ''), locale(), { numeric: true, sensitivity: 'base' })).map(sourceCard).join('') : `<p class="model-folder-empty muted folder-manager-empty">${text('noFolders')}</p>`;
  }
  function selectedFolders() {
    return `<section class="model-folder-selection" aria-label="${text('selectedFolders')}"><div class="panel-title"><strong>${text('selectedCount', { count: state.selectedFolders.length })}</strong>${button(tr('clearSelection'), 'clear-folders', '', 'subtle small-button', state.sourceBusy || !state.selectedFolders.length)}</div>${state.selectedFolders.length ? `<ul>${state.selectedFolders.map(path => `<li><span class="model-path folder-source-path">${esc(path)}</span>${button(icon('x'), 'remove-folder', path, 'icon-button', state.sourceBusy, tr('removeSelectedFolder', { path }))}</li>`).join('')}</ul>` : `<p class="muted small">${text('noSelectedFolders')}</p>`}</section>`;
  }
  function folderResults() {
    if (!state.folderResults.length) return '';
    const registered = state.folderResults.filter(item => item.status === 'registered').length;
    return `<section class="model-folder-results" aria-label="${text('registrationResults')}"><p role="status">${text('batchSummary', { registered, failed: state.folderResults.length - registered })}</p><ul>${state.folderResults.map(item => `<li class="${item.status !== 'registered' || item.scanStarted === false ? 'warning' : ''}"><span class="model-path folder-source-path">${esc(item.path)}</span><strong>${text(item.status === 'registered' ? item.scanStarted === false ? 'registeredScanPending' : 'registeredScanning' : 'registrationFailed')}</strong>${item.error ? `<span>${esc(serverMessage(item.error))}</span>` : ''}</li>`).join('')}</ul></section>`;
  }
  function folderCheckbox(path, label, current = false) {
    const selected = state.selectedFolders.includes(path);
    return `<label class="model-folder-check ${current ? 'model-current-folder' : ''}"><input type="checkbox" data-m-folder="${esc(path)}" ${selected ? 'checked' : ''} ${state.sourceBusy || !selected && state.selectedFolders.length >= 100 ? 'disabled' : ''} aria-label="${text('selectFolder', { path })}">${current ? `<span>${esc(label)}</span>` : ''}</label>`;
  }
  function dialogs() {
    const directory = state.directory;
    return `${failureDialog()}<dialog class="model-preview-dialog" data-m-dialog="preview" aria-label="${text('openPreview')}">${state.previewOpen && state.detail ? `<div class="panel-title"><strong>${esc(modelTitle(state.detail))}</strong>${button(icon('x'), 'close-preview', '', 'icon-button', false, tr('closePreview'))}</div>${fullPreview(state.detail)}` : ''}</dialog>
    <dialog class="model-source-dialog folder-manager" data-m-dialog="sources" aria-labelledby="model-sources-title">
      <header class="model-folder-header folder-manager-header"><div><h2 id="model-sources-title">${text('manageTitle')}</h2><div class="model-folder-summary folder-manager-summary" data-m-folder-summary>${folderSummary()}</div></div><div class="model-folder-header-actions folder-manager-header-actions">${button(text('addFoldersTitle'), 'focus-add-folder', '', 'model-folder-add-shortcut folder-manager-add-shortcut')}<button type="button" class="icon-button" data-m-action="close-manage" aria-label="${text('closeFolders')}">${icon('x')}</button></div></header>
      <div class="model-folder-errors folder-manager-errors" data-m-source-error>${alert(state.sourceActionError)}</div>
      <div class="model-folder-layout folder-manager-layout">
        <section class="model-folder-registry folder-manager-registry" aria-labelledby="model-registered-title"><h3 id="model-registered-title" tabindex="-1" data-m-registered-heading>${text('registeredFoldersTitle')}</h3><p class="model-folder-help folder-manager-help">${text('registeredFoldersHelp')}</p><div data-m-sync-settings>${folderSyncSettings()}</div>
          <div class="model-source-columns folder-source-columns" aria-hidden="true"><span>${text('folder')}</span><span>${text('modelsList')}</span><span>${text('folderLocalScan')}</span><span>Civitai</span><span>${text('folderAutoSync')}</span><span></span></div><div class="model-source-list folder-source-list">${sourceList()}</div>
        </section>
        <aside class="model-folder-add folder-manager-add" aria-labelledby="model-add-folders-title"><h3 id="model-add-folders-title">${text('addFoldersTitle')}</h3><p class="model-folder-help folder-manager-help">${text('registerHint')}</p><form data-m-form="add-folder"><label class="field"><span>${text('folderPath')}</span><input data-m-field="folderPath" type="text" value="${esc(state.folderPath)}" placeholder="${text('pathPlaceholder')}" autocomplete="off" ${state.sourceBusy ? 'disabled' : ''}></label><div class="toolbar">${button(icon('folder') + text('browseFolders'), 'browse', '', '', state.sourceBusy)}<button type="submit" class="button" ${state.sourceBusy ? 'disabled' : ''}>${text('addToSelection')}</button></div></form><div data-m-folder-review>${selectedFolders()}<div class="model-registration-sync"><label class="model-sync-check"><input type="checkbox" data-m-auto-sync ${state.registerAutoSync ? 'checked' : ''} ${state.sourceBusy ? 'disabled' : ''} aria-describedby="model-registration-sync-help"><span>${text('autoSync')}</span></label><p id="model-registration-sync-help" class="muted small">${text('autoSyncHelp')}</p></div><div class="toolbar model-register-actions">${button(text(state.sourceBusy ? 'processing' : 'registerSelected', { count: state.selectedFolders.length }), 'register-folders', '', 'primary', state.sourceBusy || !state.selectedFolders.length)}</div></div><div data-m-folder-results>${folderResults()}</div></aside>
      </div>
    </dialog>
    <dialog class="model-directory-dialog" data-m-dialog="directories" aria-labelledby="model-directory-title"><div class="panel-title"><h2 id="model-directory-title">${text('browseTitle')}</h2><button type="button" class="icon-button" data-m-action="close-browser" aria-label="${text('closeBrowser')}">${icon('x')}</button></div><p class="muted small">${text('browseHint')}</p><form class="model-directory-form" data-m-form="browse"><label class="field"><span>${text('browsePath')}</span><input data-m-field="browseInput" value="${esc(state.browseInput)}" placeholder="${text('browsePlaceholder')}" autocomplete="off" ${state.sourceBusy ? 'disabled' : ''}></label><button type="submit" class="button" ${state.directoryLoading || state.sourceBusy ? 'disabled' : ''}>${text('go')}</button></form><div class="toolbar" data-m-directory-nav>${button(tr('drives'), 'browse-path', '', '', state.sourceBusy)}${directory?.parent ? button(tr('parentFolder'), 'browse-path', directory.parent, '', state.sourceBusy) : ''}</div><div data-m-directory-error>${alert(state.directoryError)}</div><div class="model-directory-list folder-directory-list" aria-busy="${state.directoryLoading}">${state.directoryLoading ? `<p class="muted" role="status">${text('loadingFolders')}</p>` : !directory ? `<p class="muted">${text('chooseLocation')}</p>` : ((directory.path ? directory.items || [] : directory.roots || []).map(item => renderFolderBrowserEntry({ checkboxHtml: folderCheckbox(item.path, item.name || item.path), nameHtml: esc(item.name || item.path), browseAttributes: `data-m-browse="${esc(item.path)}"`, disabled: state.sourceBusy, icon })).join('') || `<p class="muted">${text('noChildren')}</p>`)}</div><div class="model-directory-footer"><p class="model-path folder-source-path">${esc(directory?.path || tr('chooseDrive'))}</p>${directory?.path && !state.directoryLoading && !state.directoryError ? folderCheckbox(directory.path, tr('selectCurrentFolder'), true) : ''}${selectedFolders()}<div class="toolbar">${button(tr('closeBrowser'), 'close-browser')}${button(text('reviewSelected', { count: state.selectedFolders.length }), 'choose-directory', '', 'primary', !state.selectedFolders.length || state.sourceBusy)}</div></div></dialog>`;
  }

  function render(){const showConnectionGuidance=!state.manageOpen&&civitaiAccessFailure();return '<div class="real-models"><header class="studio-assets-heading"><div><span class="studio-kicker">'+text('studioKicker')+'</span><h1>'+text('studioTitle')+'</h1></div><p>'+text('studioDescription')+'</p></header><div data-model-civitai-guidance'+(showConnectionGuidance?'':' hidden')+'>'+(showConnectionGuidance?civitaiConnectionGuidance({accessFailure:true}):'')+'</div>'+renderBrowser()+(state.selected&&!state.quickView&&!isStaged()?detailContent():'')+dialogs()+'</div>';}

  function refresh() {
    if (!root || !root.isConnected) return;
    const focused = document.activeElement;
    const browseScope = focused && root.contains(focused) ? focused.closest('.scope-rail,.asset-browse-controls') : null;
    const browseFocus = browseScope ? {
      scope: browseScope.matches('.scope-rail') ? '.scope-rail' : '.asset-browse-controls',
      tag: focused.tagName.toLowerCase(),
      attributes: [...focused.attributes].filter(attribute => attribute.name.startsWith('data-')).map(attribute => [attribute.name, attribute.value]),
    } : null;
    const browseControls = target => [...root.querySelectorAll(`${target.scope} ${target.tag}`)].filter(node => target.attributes.every(([name, value]) => node.getAttribute(name) === value));
    if (browseFocus) browseFocus.index = browseControls(browseFocus).indexOf(focused);
    const field = focused && root.contains(focused) ? focused.getAttribute('data-m-field') : null;
    const selectedFolder = focused && root.contains(focused) ? focused.getAttribute('data-m-folder') : null;
    const syncSource = focused && root.contains(focused) ? focused.getAttribute('data-m-sync-source') : null;
    const watchSource = focused && root.contains(focused) ? focused.getAttribute('data-m-watch-source') : null;
    const registrationSync = focused && root.contains(focused) && focused.hasAttribute('data-m-auto-sync');
    const sourceAction = focused && root.contains(focused) && focused.closest('.model-source-card') ? { action: focused.getAttribute('data-m-action'), value: focused.getAttribute('data-value') } : null;
    const recordAction = focused && root.contains(focused) && focused.closest('.model-missing-record') ? { action: focused.getAttribute('data-m-action'), value: focused.getAttribute('data-value') } : null;
    let selection;
    if (field) { try { selection = [focused.selectionStart, focused.selectionEnd]; } catch {} }
    const current = root.querySelector('.real-models');
    const sameDetail=root.querySelector('[data-asset-detail]')?.dataset.assetId===state.selected;
    const scrollSelectors = ['.model-source-dialog','.model-folder-layout','.model-folder-registry','.model-folder-add','.model-failures-dialog','.model-directory-list','.scope-rail','.asset-navigation-content','.asset-library-scroll',...(sameDetail?assetDetailScrollSelectors:[])];
    const scrolls = scrollSelectors.flatMap(selector=>[...root.querySelectorAll(selector)].map((node,index)=>({selector,index,top:node.scrollTop,left:node.scrollLeft})));
    const exampleScroll=sameDetail?root.querySelector('[data-m-example-strip]')?.scrollLeft:undefined;
    const exampleFocus=sameDetail&&focused&&root.contains(focused)&&focused.closest?.('.model-example-section')?{action:focused.getAttribute('data-m-action'),value:focused.getAttribute('data-value'),strip:focused.hasAttribute('data-m-example-strip')}:null;
    const relatedOpen=sameDetail?root.querySelector('.asset-detail-related')?.open:undefined;
    const expanded = sameDetail?[...root.querySelectorAll('.model-metadata-item[open]')].map(node => node.querySelector('summary')?.textContent):[];
    const failureDetails = [...root.querySelectorAll('[data-m-failure-detail][open]')].map(node => node.dataset.mFailureDetail);
    const navigationToolsOpen = root.querySelector('[data-model-navigation-tools]')?.open;
    refreshing = true;
    if (!current) root.innerHTML = render();
    else {
      const template = document.createElement('template'); template.innerHTML = render();
      const next = template.content.querySelector('.real-models');
      for(const selector of ['.studio-assets-heading','[data-model-civitai-guidance]','.model-browser-view','[data-asset-detail]']){
        const oldNode=current.querySelector(selector),newNode=next.querySelector(selector);
        if(oldNode&&newNode){
          if(selector==='.model-browser-view'){
            oldNode.hidden=!!state.selected&&!state.quickView&&!isStaged();oldNode.inert=oldNode.hidden;
            const oldBrowser=oldNode.querySelector('.asset-browser');if(oldBrowser){oldBrowser.hidden=oldNode.hidden;oldBrowser.inert=oldNode.hidden;oldBrowser.dataset.modelQuickOpen=String(state.quickView&&!!state.selected);if(isStaged())oldBrowser.dataset.modelDocked='true';else delete oldBrowser.dataset.modelDocked;}
          }
          if(!composingQuery&&oldNode.outerHTML!==newNode.outerHTML){
            if(selector==='.model-browser-view'&&oldNode.querySelector('.asset-grid')&&newNode.querySelector('.asset-grid')){
              for(const part of ['.model-source-status','.scope-rail','.model-list-scope','.library-tools','.model-selection-bar','.asset-filter-row','.results-meta','.model-list-error','.model-pagination']){
                const before=oldNode.querySelector(part),after=newNode.querySelector(part);
                if(before&&after&&before.outerHTML!==after.outerHTML){
                  if(part==='.scope-rail'){
                    const main=before.querySelector('.asset-navigation-main'),nextMain=after.querySelector('.asset-navigation-main');
                    if(main&&nextMain){
                      const title=main.querySelector('.asset-navigation-title'),nextTitle=nextMain.querySelector('.asset-navigation-title');
                      if(title&&nextTitle&&title.textContent!==nextTitle.textContent)title.textContent=nextTitle.textContent;
                      const body=main.querySelector('.asset-navigation-body'),nextBody=nextMain.querySelector('.asset-navigation-body');
                      if(body&&nextBody&&body.outerHTML!==nextBody.outerHTML)body.replaceWith(nextBody);
                      continue;
                    }
                  }
                  const input=before.querySelector('[data-m-field="query"]'),replacement=after.querySelector('[data-m-field="query"]');if(input&&replacement)replacement.replaceWith(input);
                  before.replaceWith(after);
                }
              }
              const grid=oldNode.querySelector('.asset-grid'),nextGrid=newNode.querySelector('.asset-grid');
              if(grid&&nextGrid&&grid.outerHTML!==nextGrid.outerHTML)patchAssetCards(grid,nextGrid,'data-model-card');
              const quick=oldNode.querySelector('[data-model-quick]'),nextQuick=newNode.querySelector('[data-model-quick]');
              if(quick&&nextQuick){
                if(quick.dataset.modelId===nextQuick.dataset.modelId){
                  for(const part of ['.model-quick-copy','.model-quick-actions']){const before=quick.querySelector(part),after=nextQuick.querySelector(part);if(before&&after&&before.outerHTML!==after.outerHTML)before.replaceWith(after);}
                  const visual=quick.querySelector('.model-quick-visual'),nextVisual=nextQuick.querySelector('.model-quick-visual');if(visual&&nextVisual&&visual.outerHTML!==nextVisual.outerHTML&&!patchAssetMedia(visual,nextVisual))visual.replaceWith(nextVisual);
                }else quick.replaceWith(nextQuick);
              }else if(nextQuick)oldNode.querySelector('.asset-browser')?.append(nextQuick);else quick?.remove();
              const dock=oldNode.querySelector('.model-dock'),nextDock=newNode.querySelector('.model-dock');if(!dock&&nextDock)oldNode.querySelector('.asset-browser')?.append(nextDock.cloneNode(true));else if(dock&&!nextDock)dock.remove();
              const top=oldNode.querySelector('.gallery-to-top'),nextTop=newNode.querySelector('.gallery-to-top');if(top&&nextTop&&top.outerHTML!==nextTop.outerHTML)top.replaceWith(nextTop);
              oldNode.querySelector('.asset-results')?.setAttribute('aria-busy',String(state.listLoading));
              continue;
            }
            if (selector === '[data-asset-detail]' && sameDetail && patchAssetDetail(oldNode, newNode)) continue;
            const query=oldNode.querySelector('[data-m-field="query"]'),nextQuery=newNode.querySelector('[data-m-field="query"]');
            if(query&&nextQuery)nextQuery.replaceWith(query);oldNode.replaceWith(newNode);
          }
        }else if(newNode)current.insertBefore(newNode,current.querySelector('dialog'));else oldNode?.remove();
      }
      const replaceContent = selector => {
        const oldNode = current.querySelector(selector); const newNode = next.querySelector(selector);
        if (oldNode && newNode && oldNode.innerHTML !== newNode.innerHTML && !patchAssetMedia(oldNode, newNode)) oldNode.innerHTML = newNode.innerHTML;
      };
      // Dialogs and both path inputs stay attached during polling. No close/showModal cycle.
      for (const selector of ['[data-m-dialog="preview"]', '[data-m-failures-content]', '[data-m-source-error]', '[data-m-folder-review]', '[data-m-folder-results]', '[data-m-folder-summary]', '[data-m-sync-settings]', '.model-source-list', '[data-m-directory-nav]', '[data-m-directory-error]', '.model-directory-list', '.model-directory-footer']) replaceContent(selector);
      for (const name of ['folderPath', 'browseInput']) {
        const input = current.querySelector(`[data-m-field="${name}"]`);
        const newInput = next.querySelector(`[data-m-field="${name}"]`);
        if (input && newInput) { if (input.value !== state[name]) input.value = state[name]; input.disabled = newInput.disabled; }
      }
      for (const selector of ['[data-m-form="add-folder"] button', '[data-m-form="browse"] button']) {
        const oldButtons = current.querySelectorAll(selector); const nextButtons = next.querySelectorAll(selector);
        oldButtons.forEach((node, index) => { if (nextButtons[index]) { node.disabled = nextButtons[index].disabled; if (node.innerHTML !== nextButtons[index].innerHTML) node.innerHTML = nextButtons[index].innerHTML; } });
      }
      const directoryList = current.querySelector('.model-directory-list');
      directoryList?.setAttribute('aria-busy', String(state.directoryLoading));
    }
    for (const node of root.querySelectorAll('.model-metadata-item')) if (expanded.includes(node.querySelector('summary')?.textContent)) node.open = true;
    for (const node of root.querySelectorAll('[data-m-failure-detail]')) if (failureDetails.includes(node.dataset.mFailureDetail)) node.open = true;
    const relatedPanel=root.querySelector('.asset-detail-related');if(relatedPanel&&relatedOpen!==undefined)relatedPanel.open=relatedOpen;
    showDialogs();
    if (field) {
      const input = root.querySelector(`[data-m-field="${field}"]`);
      if (input && document.activeElement !== input) {
        input.focus({ preventScroll: true });
        if (selection && selection[0] !== null) { try { input.setSelectionRange(...selection); } catch {} }
      }
    }
    if (selectedFolder) [...root.querySelectorAll('[data-m-folder]')].find(input => input.dataset.mFolder === selectedFolder)?.focus({ preventScroll: true });
    if (syncSource) [...root.querySelectorAll('[data-m-sync-source]')].find(input => input.dataset.mSyncSource === syncSource)?.focus({ preventScroll: true });
    if (watchSource) [...root.querySelectorAll('[data-m-watch-source]')].find(input => input.dataset.mWatchSource === watchSource)?.focus({ preventScroll: true });
    if (registrationSync) root.querySelector('[data-m-auto-sync]')?.focus({ preventScroll: true });
    if (sourceAction?.action) [...root.querySelectorAll('.model-source-card [data-m-action]')].find(node => node.dataset.mAction === sourceAction.action && node.dataset.value === sourceAction.value && !node.closest('[hidden]'))?.focus({ preventScroll: true });
    if (recordAction?.action) [...root.querySelectorAll('.model-missing-record [data-m-action]')].find(node => node.dataset.mAction === recordAction.action && node.dataset.value === recordAction.value && !node.disabled)?.focus({ preventScroll: true });
    const strip=root.querySelector('[data-m-example-strip]');if(strip&&exampleScroll!==undefined)strip.scrollLeft=exampleScroll;
    updateExampleNavigation();
    if(exampleFocus){const target=exampleFocus.strip?strip:root.querySelector(`[data-m-action="${exampleFocus.action}"][data-value="${exampleFocus.value}"]`);target?.focus({preventScroll:true});}
    navigation.restore(root);
    if(browseFocus&&document.activeElement!==focused){const control=browseControls(browseFocus)[browseFocus.index];if(control&&!control.disabled&&!control.closest('[hidden]'))control.focus({preventScroll:true});}
    const navigationTools = root.querySelector('[data-model-navigation-tools]');
    if (navigationTools && navigationToolsOpen !== undefined) navigationTools.open = navigationToolsOpen;
    refreshing = false;motion.sync();videos.sync();
    // Region width/collapse restoration precedes scrolling, so the browser uses
    // the final viewport and keeps the current pane position during quiet polls.
    for(const {selector,index,top,left}of scrolls){const node=root.querySelectorAll(selector)[index];if(node){node.scrollTop=top;node.scrollLeft=left;}}
  }
  function showDialogs() {
    if (!root) return;
    const wanted = { preview: state.previewOpen, sources: state.manageOpen, directories: state.browserOpen, failures: state.failuresOpen };
    const dialogs = [...root.querySelectorAll('[data-m-dialog]')].sort((a, b) => Number(a.dataset.mDialog === 'failures') - Number(b.dataset.mDialog === 'failures'));
    for (const dialog of dialogs) {
      if (wanted[dialog.dataset.mDialog] && !dialog.open) dialog.showModal();
      else if (!wanted[dialog.dataset.mDialog] && dialog.open) dialog.close();
    }
  }
  async function loadSources({ quiet = false } = {}) {
    const token = epoch; const sequence = ++sourceSequence;
    if (!quiet) state.sourceLoading = true;
    try {
      const data = await api('/api/model-assets/sources?'+new URLSearchParams({purpose:state.purpose,...(getLibraryScope()==='models'?{scope:'models'}:{})})); if (!active(token) || sequence !== sourceSequence) return;
      if (!Array.isArray(data.items)) throw new Error(tr('invalidSources'));
      state.sources = data.items; state.sourcesLoaded = true; state.sourceError = '';
      syncSummary.observe(state.sources);
      localSummary.observe(state.sources);
      if (state.sourceId !== 'all' && !state.sources.some(s => s.id === state.sourceId)) { state.sourceId = 'all'; state.folder = ''; }
      if (!state.sources.length) state.hashPending.clear();
    } catch (error) {
      if (active(token) && sequence === sourceSequence && !isAbort(error)) { state.sourcesLoaded = true; state.sourceError = error.message; }
    } finally { if (active(token) && sequence === sourceSequence) state.sourceLoading = false; }
  }
  function modelQuery() {
    const excludeOther = state.scope === 'classification' && state.group === 'all';
    return new URLSearchParams({ q: state.query, group: state.group, sourceId: state.sourceId, ...(state.folder ? { folder: state.folder } : {}), status: state.status, metadata: state.metadata, family: state.base, sort: state.sort, view: 'summary', scope: getLibraryScope() === 'models' ? 'models' : 'all', purpose:state.purpose, ...(excludeOther ? { excludeOther: 'true' } : {}) });
  }
  function resetModelRange() {
    state.selectedIds.clear();
    const scroller=root?.querySelector('.asset-library-scroll');if(scroller)scroller.scrollTop=0;
    ++listSequence; listRequest?.controller.abort(); listRequest = null; appendRequest = null;
    state.rangeLimit = state.limit; state.items = []; state.total = 0;
    state.listError = ''; state.listLoading = false; state.listRetry = 'refresh';
  }
  function ensureQuickPreview(preferredId='') {
    if(!root||state.selected&&!state.quickView)return;
    if(state.items.some(item=>item.id===state.selected))return;
    const item=state.items.find(item=>item.id===preferredId)||state.items[0];
    if(item){void selectModel(item.id,{item,quick:true,history:false,automatic:true});return;}
    if(state.selected){++detailSequence;++relatedSequence;clearTimeout(relatedTimer);relatedTimer=null;videos.pauseAll();}
    Object.assign(state,{selected:'',quickView:false,detail:null,detailLoading:false,detailError:'',related:null,relatedLoading:false,relatedError:'',previewChoice:null,openingPreview:null});
  }
  async function loadModels({ quiet = false, append = false } = {}) {
    if (quiet && (queryTimer || composingQuery)) return;
    const params = modelQuery(), key = params.toString();
    // Polling joins the current read instead of replacing an append or issuing
    // another overlapping refresh. A filter change invalidates the old read.
    if (listRequest?.key === key) return listRequest.promise;
    listRequest?.controller.abort();
    const token = epoch, sequence = ++listSequence, controller = new AbortController();
    const target = state.rangeLimit + (append ? state.limit : 0);
    const request = { key, controller, append, quiet, promise: null }; listRequest = request;
    // A background re-read stays silent: it neither shows Loading nor holds
    // back the next page while the list is being scrolled.
    if (!quiet) state.listLoading = true; state.listRetry = append ? 'append' : 'refresh';
    if (!quiet) refresh();
    request.promise = (async () => {
      try {
        // A next page reads only what follows the loaded list (reading the whole
        // prefix again took seconds per page). If the list's total moved since
        // it was loaded (a sync left or joined the filter), the prefix is read
        // again so no member is skipped; the quiet refresh settles the rest.
        let offset = append ? state.items.length : 0, total = 0, facets = null, partial = append;
        const items = new Map(append ? state.items.map(item => [item.id, item]) : []);
        do {
          const limit = Math.min(120, target - offset);
          const page = new URLSearchParams(params); page.set('offset', String(offset)); page.set('limit', String(limit));
          const data = await api(`/api/model-assets?${page}`, { signal: controller.signal });
          if (!active(token) || sequence !== listSequence || key !== modelQuery().toString()) return;
          if (!Array.isArray(data.items)) throw new Error(tr('invalidModels'));
          total = Number(data.total) || 0; facets = data.facets || facets;
          if (partial && total !== state.total) { partial = false; offset = 0; items.clear(); continue; }
          partial = false;
          for (const item of data.items) items.set(item.id, item);
          offset += data.items.length;
          if (!data.items.length) break;
        } while (offset < target && offset < total);
        if (!active(token) || sequence !== listSequence) return;
        // Commit together, keeping existing cards and scroll intact on failure.
        state.items = [...items.values()]; state.total = total; state.rangeLimit = target;
        if (facets || !append) state.facets = { total: Number.isInteger(facets?.total) ? facets.total : null, libraryTotal: Number.isInteger(facets?.libraryTotal) ? facets.libraryTotal : null, purposes: facets?.purposes || [], groups: facets?.groups || [], bases: facets?.bases || [], statuses: facets?.statuses || [], familyGroups: facets?.familyGroups || [], folders: facets?.folders || [] };
        state.listError = '';
        for (const item of state.items) if (['ready', 'error'].includes(item.hashStatus)) state.hashPending.delete(item.id);
        ensureQuickPreview();
      } catch (error) {
        if (active(token) && sequence === listSequence && !isAbort(error)) state.listError = error.message;
      } finally {
        if (listRequest === request) listRequest = null;
        if (active(token) && sequence === listSequence) { state.listLoading = false; refresh(); globalThis.requestAnimationFrame?.(readNearEnd); }
      }
    })();
    return request.promise;
  }
  async function loadMoreModels() {
    if (appendRequest || listRequest?.append || state.items.length >= state.total) return;
    // A background re-read gives way to the page the user is scrolling to.
    if (listRequest?.quiet && !listRequest.append) { ++listSequence; listRequest.controller.abort(); listRequest = null; }
    const request = {}, token = epoch, sequence = listSequence;
    appendRequest = request;
    try {
      // A quiet refresh may already be running when the user clicks. Honor
      // that click once it settles instead of dropping it or racing its data.
      if (listRequest) { refresh(); await listRequest.promise; }
      if (active(token) && sequence === listSequence) await loadModels({ append: true });
    } finally { if (appendRequest === request) appendRequest = null; }
  }
  function remoteItem(version){
    const image=(version.images||[]).find(image=>isVideo(image)||image.type==='image'&&image.previewUrl?.startsWith('/api/civitai/media/'));
    return{id:'civitai:'+version.id,name:version.modelName||version.name,displayName:version.modelName||version.name,file:'',group:'other',kind:version.type,family:classifyModelFamily({group:'loras',path:'model',base:version.baseModel}).family,base:version.baseModel,format:'',availability:'remote',remoteOnly:true,hasPreview:false,remotePreview:image?.posterUrl||image?.previewUrl||'',remoteMedia:image,metadata:{},metadataSummary:{baseModel:version.baseModel,version:version.name,creator:version.creator,description:version.description,tags:version.tags||[]},triggerWords:version.triggerWords||[],civitai:{status:'cached',version,checkedAt:version.checkedAt}};
  }
  async function loadDetail(id, { quiet = false } = {}) {
    const token = epoch; const sequence = ++detailSequence;
    if (!quiet) { state.detailLoading = true; state.detailError = ''; refresh(); }
    try {
      let data;
      if(id.startsWith('civitai:')){const value=await api('/api/civitai/versions/'+idPath(id.slice(8))+'?cached=1'),version=value.version||value;if(String(version?.id)!==id.slice(8))throw new Error(tr('invalidDetail'));data=remoteItem(version);}
      else data=detailData(await api('/api/model-assets/'+idPath(id)));
      if (!active(token) || sequence !== detailSequence || state.selected !== id) return;
      if (!data?.id||data.id!==id) throw new Error(tr('invalidDetail'));
      if (isModelPackage(data)) { ++relatedSequence; relatedRequest=null; clearTimeout(relatedTimer); relatedTimer=null; state.related=null; state.relatedLoading=false; state.relatedError=''; }
      state.detail = data; state.detailError = '';state.openingPreview=null;
      if (['ready', 'error'].includes(data.hashStatus)) state.hashPending.delete(id);
    } catch (error) { if (active(token) && sequence === detailSequence && state.selected === id && !isAbort(error)) { state.detailError = error.message; state.hashPending.delete(id); } }
    finally { if (active(token) && sequence === detailSequence&&state.selected===id) { state.detailLoading = false; refresh(); schedulePoll(); } }
  }
  function resetClassification() {
    ++classificationSequence;
    Object.assign(state, { classification: null, classificationDraft: '', classificationPurposeDraft: null, classificationLoading: false, classificationSaving: false, classificationError: '', classificationStale: false });
  }
  const classificationPurposes = values => MODEL_CLASSIFICATION_PURPOSES.filter(value => Array.isArray(values) && values.includes(value));
  const sameClassificationPurposes = (left, right) => JSON.stringify(classificationPurposes(left)) === JSON.stringify(classificationPurposes(right));
  function validClassification(data, id) {
    return data?.id === id && ['auto', 'creative', 'auxiliary', 'unknown'].includes(data.mode)
      && typeof data.revision === 'string' && data.revision.length > 0 && data.revision.length <= 256
      && ['creative', 'auxiliary', 'unknown'].includes(data.modelRole?.role)
      && ['checkpoints', 'diffusion', 'loras', 'auxiliary', 'other'].includes(data.browseGroup)
      && Array.isArray(data.purposes) && Array.isArray(data.selectedPurposes)
      && data.selectedPurposes.length === classificationPurposes(data.selectedPurposes).length;
  }
  async function loadClassification(id, { preserveDraft = false } = {}) {
    if (!id || id !== state.selected || state.detail?.remoteOnly || isModelPackage(state.detail)
      || id.startsWith('civitai:') || id.startsWith('package:') || state.classificationLoading || state.classificationSaving) return;
    const token = epoch, sequence = ++classificationSequence, draft = state.classificationDraft, purposeDraft = state.classificationPurposeDraft;
    state.classificationLoading = true; state.classificationError = ''; refresh();
    try {
      const data = await api('/api/model-assets/' + idPath(id) + '/classification');
      if (!active(token) || sequence !== classificationSequence || state.selected !== id) return;
      if (!validClassification(data, id)) throw new Error(tr('classificationInvalid'));
      state.classification = data; state.classificationDraft = preserveDraft && draft ? draft : data.mode;
      state.classificationPurposeDraft = preserveDraft && purposeDraft !== null ? classificationPurposes(purposeDraft) : classificationPurposes(data.selectedPurposes.length ? data.selectedPurposes : data.purposes);
      state.classificationStale = false;
      if (state.detail?.id === id) state.detail = { ...state.detail, modelRole: data.modelRole, browseGroup: data.browseGroup, purposes: data.purposes };
    } catch (error) {
      if (active(token) && sequence === classificationSequence && state.selected === id && !isAbort(error)) state.classificationError = error.message;
    } finally {
      if (active(token) && sequence === classificationSequence && state.selected === id) { state.classificationLoading = false; refresh(); }
    }
  }
  function useAsGenerationModel(id) {
    if (!id || id !== state.selected || state.detail?.remoteOnly || isModelPackage(state.detail) || state.classificationSaving || state.classificationLoading) return;
    state.classificationDraft = 'creative';
    state.classificationPurposeDraft ??= classificationPurposes(state.classification?.selectedPurposes?.length ? state.classification.selectedPurposes : state.detail?.purposes);
    refresh();
    const editor = root?.querySelector('[data-m-classification]');
    if (editor) editor.open = true;
    if (state.classification?.id !== id) void loadClassification(id, { preserveDraft: true });
    else root?.querySelector('[data-m-classification-purpose]')?.focus({ preventScroll: true });
  }
  async function saveClassification() {
    const id = state.selected, current = state.classification, mode = state.classificationDraft, purposes = classificationPurposes(state.classificationPurposeDraft);
    if (!id || state.classificationLoading || state.classificationSaving || state.classificationStale
      || current?.id !== id || current.editable === false || isModelPackage(state.detail) || state.detail?.remoteOnly
      || !['auto', 'creative', 'auxiliary', 'unknown'].includes(mode)
      || mode === 'creative' && !purposes.length
      || current.mode === mode && (mode !== 'creative' || sameClassificationPurposes(purposes, current.selectedPurposes))) return;
    const token = epoch, sequence = classificationSequence;
    state.classificationSaving = true; state.classificationError = ''; refresh();
    try {
      const data = await api('/api/model-assets/' + idPath(id) + '/classification', { method: 'PUT', body: { mode, ...(mode === 'creative' ? { purposes } : {}), revision: current.revision } });
      if (!active(token) || sequence !== classificationSequence || state.selected !== id) return;
      if (!validClassification(data, id) || data.mode !== mode || mode === 'creative' && !sameClassificationPurposes(data.selectedPurposes, purposes)) throw new Error(tr('classificationInvalid'));
      state.classification = data; state.classificationDraft = data.mode; state.classificationPurposeDraft = classificationPurposes(data.selectedPurposes.length ? data.selectedPurposes : data.purposes);
      if (state.detail?.id === id) state.detail = { ...state.detail, modelRole: data.modelRole, browseGroup: data.browseGroup, purposes: data.purposes };
      await Promise.all([loadModels({ quiet: true }), loadDetail(id, { quiet: true })]);
      if (active(token) && sequence === classificationSequence && state.selected === id) toast(tr('classificationSaved'), { kind: 'success' });
    } catch (error) {
      if (active(token) && sequence === classificationSequence && state.selected === id && !isAbort(error)) {
        state.classificationStale = error.statusCode === 409;
        state.classificationError = state.classificationStale ? tr('classificationChanged') : error.message;
      }
    } finally {
      if (active(token) && sequence === classificationSequence && state.selected === id) { state.classificationSaving = false; refresh(); }
    }
  }
  function scheduleRelated(){
    clearTimeout(relatedTimer);relatedTimer=null;
    if(!root||document.hidden||!state.selected||state.selected.startsWith('civitai:')||state.relatedError||!(Number(state.related?.relationIndex?.pending)>0))return;
    const id=state.selected,token=epoch;
    relatedTimer=setTimeout(()=>{relatedTimer=null;if(!document.hidden&&active(token)&&state.selected===id)return loadRelated(id,{quiet:true});},2000);
  }
  function loadRelated(id,{quiet=false}={}){
    if(id.startsWith('civitai:') || isModelPackage(state.detail) || id.startsWith('package:'))return Promise.resolve();
    if(relatedRequest?.id===id&&relatedRequest.token===epoch&&relatedRequest.sequence===relatedSequence)return relatedRequest.promise;
    clearTimeout(relatedTimer);relatedTimer=null;
    const token=epoch,sequence=++relatedSequence,request={id,token,sequence,promise:null};
    if(!quiet&&!state.related)state.relatedLoading=true;state.relatedError='';if(!quiet)refresh();
    relatedRequest=request;
    request.promise=(async()=>{
      try{
        const data=await api('/api/models/'+idPath(id)+'/related-images?limit=24');
        if(!active(token)||sequence!==relatedSequence||state.selected!==id)return;
        if(!Array.isArray(data.items))throw new Error(tr('invalidRelated'));
        state.related=data;state.relatedError='';
      }catch(error){if(active(token)&&sequence===relatedSequence&&state.selected===id&&!isAbort(error))state.relatedError=error.message;}
      finally{
        if(relatedRequest===request)relatedRequest=null;
        if(active(token)&&sequence===relatedSequence&&state.selected===id){state.relatedLoading=false;refresh();scheduleRelated();}
      }
    })();
    return request.promise;
  }
  async function pollBackgroundHashes() {
    const token = epoch;
    await Promise.all([...state.hashPending].filter(id => id !== state.selected).map(async id => {
      try {
        const item = detailData(await api(`/api/models/${idPath(id)}`));
        if (active(token) && item.hashStatus !== 'hashing') state.hashPending.delete(id);
      } catch (error) { if (active(token) && !isAbort(error)) { state.hashPending.delete(id); toast(error.message); } }
    }));
  }
  function needsMainPolling() { return !!state.syncJob || state.sources.some(s => isSourceRunning(s) || isCivitaiSourceRunning(s) || s.watchEnabled) || state.hashPending.size > 0 || state.detail?.hashStatus === 'hashing'; }
  function needsEnrichmentPolling() { return !!state.selected && !state.quickView && state.detailTab === 'file' && !!state.detail?.hash && !state.detail?.remoteOnly && Number(state.detail?.hashProfileVersion || 0) < 2 && ['pending', 'running'].includes(state.detail?.hashEnrichment?.status); }
  function needsPolling() { return needsMainPolling() || needsEnrichmentPolling(); }
  function schedulePoll() {
    clearTimeout(pollTimer); pollTimer = null;
    if (!root || document.hidden || polling || !needsPolling()) return;
    pollTimer = setTimeout(async () => {
      if (!root || document.hidden) return; polling = true; const token = epoch, selected = state.selected;
      if (!needsMainPolling() && needsEnrichmentPolling()) {
        await loadDetail(selected, { quiet: true }); polling = false;
        if (active(token)) { refresh(); schedulePoll(); } return;
      }
      const relationKey = item => JSON.stringify([item?.hash,item?.hashStatus,item?.metadataSummary,item?.civitai,item?.refreshState]);
      const previousRelationKey=relationKey(state.detail);
      if (state.syncJob) {try {const job=await api('/api/civitai/jobs/'+idPath(state.syncJob));if(!['queued','running'].includes(job.status)){state.syncJob=null;state.brokenPreviews.clear();}}catch(error){state.syncJob=null;if(!isAbort(error))toast(error.message);}}
      await Promise.all([loadSources({ quiet: true }), loadModels({ quiet: true }), pollBackgroundHashes(), ...(state.selected ? [loadDetail(state.selected, { quiet: true })] : [])]);
      if(active(token)&&selected&&selected===state.selected&&previousRelationKey!==relationKey(state.detail))await loadRelated(selected,{quiet:true});
      polling = false;
      if (active(token)) { refresh(); schedulePoll(); }
    }, state.syncJob || state.sources.some(s => isSourceRunning(s) || ['running', 'queued'].includes(civitaiSourceProgress(s)?.status)) || state.hashPending.size > 0 || state.detail?.hashStatus === 'hashing' ? 1000 : 3000);
  }
  async function reload() {
    const token = epoch; state.sourceLoading = true; refresh();
    await Promise.all([loadSources(), loadModels({ quiet: state.items.length > 0 }), ...(state.selected ? [loadDetail(state.selected, { quiet: true }),loadRelated(state.selected)] : [])]);
    if (active(token)) { refresh(); schedulePoll(); }
  }
  function visibilityChanged() {
    clearTimeout(pollTimer);pollTimer=null;clearTimeout(relatedTimer);relatedTimer=null;
    if(!root||document.hidden)return;
    if(!polling&&!state.sourceLoading&&!state.listLoading&&!queryTimer&&!composingQuery)void reload();
    else{schedulePoll();scheduleRelated();}
  }
  async function sourceAction(action, id = '') {
    if(id&&state.sources.find(source=>source.id===id)?.readOnly)return;
    if (state.sourceBusy) return;
    const paths = [...state.selectedFolders];
    if (action === 'register' && !paths.length) return;
    state.sourceBusy = true; state.sourceActionError = ''; const token = epoch; refresh();
    try {
      if (action === 'register') {
        const data = await api('/api/model-sources/batch', { method: 'POST', body: { paths, autoSync: state.registerAutoSync } });
        if (!active(token)) return;
        if (!Array.isArray(data.items)) throw new Error(tr('unreadableResponse'));
        // A registered folder whose scan failed is still registered. Only failed
        // registrations remain selected, so retry cannot duplicate successful work.
        state.folderResults = paths.map(path => data.items.find(item => item.path === path) || { path, status: 'error', error: tr('unreadableResponse') });
        const successful = new Set(state.folderResults.filter(item => item.status === 'registered').map(item => item.path));
        state.selectedFolders = state.selectedFolders.filter(path => !successful.has(path));
        toast(tr('batchSummary', { registered: successful.size, failed: paths.length - successful.size }));
      } else if (action === 'scan') {
        await api(`/api/model-sources/${idPath(id)}/scan`, { method: 'POST', body: {} });
        if (active(token)) toast(tr('scanStarted'));
      } else if (action === 'pause' || action === 'resume') {
        await api(`/api/model-sources/${idPath(id)}/${action}`, { method: 'POST', body: {} });
        if (active(token)) toast(tr(action === 'pause' ? 'scanPaused' : 'scanResumed'));
      } else {
        await api(`/api/model-sources/${idPath(id)}`, { method: 'DELETE' });
        if (active(token)) {
          state.removeSource = '';
          if (state.sourceId === id) { state.sourceId = 'all'; state.folder = ''; }
          if (state.detail?.sourceId === id) { state.selected = ''; state.detail = null; }
          toast(tr('unregistered'));
        }
      }
    } catch (error) { if (active(token) && !isAbort(error)) state.sourceActionError = error.message; }
    finally { if (active(token)) { state.sourceBusy = false; await reload(); } }
  }
  async function browse(path) {
    if (state.sourceBusy) return;
    const token = epoch; const sequence = ++directorySequence;
    state.browserOpen = true; state.directoryLoading = true; state.directoryError = ''; state.browseInput = path; refresh();
    try {
      const data = await api(`/api/directories?${new URLSearchParams({ path })}`);
      if (!active(token) || sequence !== directorySequence || !state.browserOpen) return;
      state.directory = data; state.browseInput = data.path || '';
    } catch (error) { if (active(token) && sequence === directorySequence && !isAbort(error)) { state.directoryError = error.message; state.directory = null; } }
    finally { if (active(token) && sequence === directorySequence) { state.directoryLoading = false; refresh(); } }
  }
  async function sourceCivitaiAction(action, id = '') {
    const source=state.sources.find(source=>source.id===id);
    if(!source||source.readOnly)return;
    if (state.sourceBusy || !id) return;
    const token = epoch; state.sourceBusy = true; state.sourceActionError = ''; refresh();
    try {
      await api('/api/civitai/source-sync/' + idPath(id), { method: 'POST', body: { action } });
      if (active(token) && ['enable', 'resume', 'retry'].includes(action)) syncSummary.clear();
      if (active(token)) toast(tr({ enable: 'autoSyncEnabled', disable: 'autoSyncDisabled', pause: 'civitaiSyncPaused', resume: 'civitaiSyncResumed', retry: 'civitaiSyncRetrying' }[action]));
    } catch (error) { if (active(token) && !isAbort(error)) state.sourceActionError = error.message; }
    finally { if (active(token)) { state.sourceBusy = false; await reload(); } }
  }
  async function sourceWatchAction(id, enabled) {
    if(state.sources.find(source=>source.id===id)?.readOnly)return;
    if (state.sourceBusy || !id) return;
    const token = epoch; state.sourceBusy = true; state.sourceActionError = ''; refresh();
    try { await api('/api/model-actions/watch', { method: 'PUT', body: { sourceId: id, enabled } }); }
    catch (error) { if (active(token) && !isAbort(error)) state.sourceActionError = error.message; }
    finally { if (active(token)) { state.sourceBusy = false; await reload(); } }
  }
  async function removeMissingRecord(id) {
    if (state.recordBusy || state.removeRecord !== id || state.selected !== id || state.detailLoading || state.detail?.id !== id || !canManageModelFile(state.detail) || state.detail.availability !== 'missing') return;
    const token = epoch; state.recordBusy = true; state.recordError = ''; refresh();
    try {
      const result = await api('/api/models/' + idPath(id) + '/record', { method: 'DELETE', body: {} });
      if (!active(token)) return;
      if (!result?.removed || result.id !== id) throw new Error(tr('unreadableResponse'));
      // Ignore list responses started before the removal, including lazy loads.
      ++listSequence; listRequest?.controller.abort(); listRequest = null; appendRequest = null;
      const retained = state.items.filter(item => item.id !== id);
      if (retained.length !== state.items.length) state.total = Math.max(0, state.total - 1);
      state.items = retained; state.hashPending.delete(id); state.removeRecord = ''; state.recordError = '';
      if (state.selected === id) await closeDetail({ replace: true });
      if (!active(token)) return;
      toast(tr('recordRemoved'));
      await reload();
    } catch (error) {
      if (active(token) && !isAbort(error)) {
        if (state.selected === id) state.recordError = error.message; else toast(error.message);
      }
    } finally { if (active(token)) { state.recordBusy = false; refresh(); schedulePoll(); } }
  }
  function changeFolderSelection(path, selected) {
    if (state.sourceBusy || !path) return;
    if (selected && !state.selectedFolders.includes(path) && state.selectedFolders.length >= 100) { state.sourceActionError = tr('folderSelectionLimit'); toast(state.sourceActionError); refresh(); return; }
    if (selected && !state.selectedFolders.includes(path)) state.selectedFolders.push(path);
    else if (!selected) state.selectedFolders = state.selectedFolders.filter(item => item !== path);
    state.sourceActionError = ''; refresh();
  }
  function addFolderPath() {
    if (state.sourceBusy) return;
    const path = state.folderPath.trim();
    if (!path) { state.sourceActionError = tr('enterPath'); refresh(); return; }
    if (!state.selectedFolders.includes(path) && state.selectedFolders.length >= 100) { state.sourceActionError = tr('folderSelectionLimit'); refresh(); return; }
    state.folderPath = ''; changeFolderSelection(path, true);
    root?.querySelector('[data-m-field="folderPath"]')?.focus();
  }
  async function startHash(id) {
    if (state.hashPending.has(id) || !canManageModelFile(state.detail?.id===id?state.detail:state.items.find(item=>item.id===id))) return;
    state.hashPending.add(id); state.detailError = ''; refresh(); const token = epoch;
    try {
      await api(`/api/models/${idPath(id)}/hash`, { method: 'POST', body: {} });
      if (active(token)) { if (state.selected === id) await loadDetail(id, { quiet: true }); schedulePoll(); }
    } catch (error) { if (active(token) && !isAbort(error)) { state.hashPending.delete(id); state.detailError = error.message; refresh(); } }
  }
  async function startSync(ids) {
    ids=ids.filter(id=>canManageModelFile(state.detail?.id===id?state.detail:state.items.find(item=>item.id===id)));if(!ids.length)return;
    try {const job=await api('/api/civitai/sync',{method:'POST',body:{ids}});state.syncJob=job.id;state.detailError='';refresh();schedulePoll();}
    catch(error){if(!isAbort(error)){state.detailError=error.message;toast(error.message);refresh();}}
  }
  function captureListPosition(){
    const ancestors=[];for(let node=root?.parentElement;node;node=node.parentElement)if(node.scrollTop||node.scrollLeft)ancestors.push({node,top:node.scrollTop,left:node.scrollLeft});
    const panes=['.scope-rail','.asset-navigation-content','.asset-library-scroll'].map(selector=>({selector,top:root?.querySelector(selector)?.scrollTop||0}));
    return{x:window.scrollX||0,y:window.scrollY||0,ancestors,panes};
  }
  function restoreListPosition(){
    if(!listPosition)return;for(const{node,top,left}of listPosition.ancestors||[])if(node.isConnected){node.scrollTop=top;node.scrollLeft=left;}
    for(const{selector,top}of listPosition.panes||[]){const node=root?.querySelector(selector);if(node)node.scrollTop=top;}
    window.scrollTo?.({left:listPosition.x,top:listPosition.y,behavior:'instant'});
  }
  function selectModel(id,options={}) {
    if(!id||typeof id!=='string')return Promise.resolve();
    if(id.startsWith('civitai:')&&!/^civitai:[1-9]\d*$/.test(id)){toast(tr('invalidDetail'));return Promise.resolve();}
    if(options.quick===true&&state.quickView&&state.selected===id){refresh();return Promise.resolve();}
    const staged=isStaged();state.descriptionOpen=false;
    modelDownloads.close(); resetClassification();
    ++closeSequence;++detailSequence;++relatedSequence;
    clearTimeout(relatedTimer);relatedTimer=null;
    videos.pauseAll();
    if((!state.selected||state.quickView)&&root&&!options.automatic&&!(options.restoring&&listPosition))listPosition=captureListPosition();
    const origin=motion.capture(options.origin||null);
    state.openingPreview=origin?.src?{src:origin.src,width:Math.max(1,Math.round(origin.rect?.width||1)),height:Math.max(1,Math.round(origin.rect?.height||1))}:null;
    state.previewOpen=false;state.previewChoice=null;state.selected=id;state.quickView=options.quick===true;quickOrigin=state.quickView?options.origin||null:null;
    const known=options.item||state.items.find(item=>item.id===id)||null;
    state.detail=known;
    state.detailError='';state.detailLoading=true;state.detailTab='overview';state.removeRecord='';state.recordError='';
    state.related=null;state.relatedLoading=!id.startsWith('civitai:')&&!isModelPackage(known)&&!id.startsWith('package:');state.relatedError='';
    pendingEnter=!root;
    if(options.history!==false)onDetailChange({type:'model',id},options);
    if(!root)return Promise.resolve();
    refresh();const rect=root.getBoundingClientRect?.();if(!options.automatic&&rect?.top<0)window.scrollTo?.({left:0,top:(window.scrollY||0)+rect.top-16,behavior:'instant'});
    if(!state.quickView&&!isStaged())motion.enter();if(staged&&isStaged()){stageSwapMotion();keepStageCardVisible();}return Promise.all([loadDetail(id),loadRelated(id)]);
  }
  async function closeDetail(options={}){
    if(!state.selected)return;
    modelDownloads.close();
    videos.pauseAll();
    const closing=++closeSequence,id=state.selected,wasQuick=state.quickView,keepCurrent=state.items.some(item=>item.id===id);let closed=false;
    if(!keepCurrent){++detailSequence;++relatedSequence;clearTimeout(relatedTimer);relatedTimer=null;}
    const clear=()=>{if(closeSequence!==closing||state.selected!==id)return;closed=true;resetClassification();state.previewOpen=false;state.previewChoice=null;state.openingPreview=null;if(keepCurrent)state.quickView=true;else{state.selected='';state.quickView=false;state.detail=null;state.detailError='';state.detailLoading=false;state.related=null;state.relatedLoading=false;state.relatedError='';ensureQuickPreview();}refresh();schedulePoll();restoreListPosition();};
    if(root&&!wasQuick&&isStaged())stageFlip(clear,false);else if(root&&!wasQuick)await motion.leave(clear);else clear();
    if(closed&&!(state.selected&&!state.quickView)&&options.history!==false)onDetailChange(null,options);
  }
  function changeFilter(key, value) { state[key] = value; clearTimeout(queryTimer); queryTimer = null; resetModelRange(); loadModels(); }
  async function copy(value) { try { await navigator.clipboard.writeText(String(value)); toast(tr('copied'), {kind:'success'}); } catch { toast(tr('copyFailed'), {kind:'error'}); } }
  function closeDialog(kind) {
    if (kind === 'detail') { closeDetail(); return; }
    if (kind === 'preview') state.previewOpen = false;
    if (kind === 'sources') { state.manageOpen = false; state.removeSource = ''; }
    if (kind === 'directories') { state.browserOpen = false; ++directorySequence; }
    if (kind === 'failures') { state.failuresOpen = false; state.failuresLoading = false; ++failureSequence; }
    refresh();
  }
  function mount(element) {
    unmount(); root = element; ++epoch; events = new AbortController(); const signal = events.signal;
    if(!['all','local-ai'].includes(state.purpose))state.purpose='all';
    document.addEventListener?.('visibilitychange',visibilityChanged,{signal});
    state.civitaiReturned=(globalThis.location?.hash||window.location?.hash)==='#assets/models?civitai=sync';
    if(state.civitaiReturned){state.manageOpen=true;void loadCivitaiStatus();}
    navigation.mount(root, { signal });
    provenance.mount(root,signal);
    bindAssetMoveDrag(root,{signal,cardSelector:'[data-model-card]',idAttribute:'data-model-card',getItems:()=>state.items.filter(canManageModelFile),getSelection:()=>state.selectedIds,kind:'model',openMove:(items,destination)=>{if(state.sources.find(source=>source.id===destination.sourceId)?.readOnly)return;assetMove.open(items,destination);}});
    window.addEventListener?.('awiw:gallery-prepared',()=>{if(state.selected&&!state.selected.startsWith('civitai:'))loadRelated(state.selected,{quiet:true});},{signal});
    window.addEventListener?.('resize',updateExampleNavigation,{signal});
    root.addEventListener('scroll',event=>{if(event.target.hasAttribute?.('data-m-example-strip'))updateExampleNavigation();if(event.target.matches?.('.model-browser-view .asset-library-scroll')){readNearEnd();syncToTop(event.target);}},{signal,capture:true});
    root.addEventListener('wheel',event=>{const scroller=event.target.closest?.('.asset-browser[data-model-docked=true] .asset-library-scroll');if(!scroller||event.ctrlKey||Math.abs(event.deltaX)>Math.abs(event.deltaY))return;event.preventDefault();scroller.scrollLeft+=event.deltaY;},{signal,passive:false});
    root.addEventListener('toggle', event => {
      const id = event.target.dataset?.mClassification;
      if (id && event.target.open && id === state.selected && state.classification?.id !== id && !state.classificationError) void loadClassification(id);
    }, { signal, capture: true });

    root.addEventListener('input', event => {
      const field = event.target.dataset.mField; if (!field) return;
      if (state.sourceBusy && ['folderPath', 'browseInput'].includes(field)) return;
      if (['query', 'folderPath', 'browseInput'].includes(field)) state[field] = event.target.value;
      if (field === 'query') { resetModelRange(); clearTimeout(queryTimer); queryTimer = null; if (!composingQuery && !event.isComposing) queryTimer = setTimeout(() => { queryTimer = null; loadModels(); }, 300); }
    }, { signal });
    root.addEventListener('compositionstart', event => { if (event.target.dataset.mField === 'query') { composingQuery = true; clearTimeout(queryTimer); queryTimer = null; } }, { signal });
    root.addEventListener('compositionend', event => { if (event.target.dataset.mField === 'query') { composingQuery = false; state.query = event.target.value; resetModelRange(); clearTimeout(queryTimer); queryTimer = setTimeout(() => { queryTimer = null; loadModels(); }, 300); } }, { signal });
    root.addEventListener('change', event => {
      if (event.target.hasAttribute?.('data-m-classification-purpose')) {
        const purpose = event.target.dataset.mClassificationPurpose;
        if (!state.classificationLoading && !state.classificationSaving && state.classificationDraft === 'creative' && MODEL_CLASSIFICATION_PURPOSES.includes(purpose)) {
          const chosen = new Set(state.classificationPurposeDraft || []);
          if (event.target.checked) chosen.add(purpose); else chosen.delete(purpose);
          state.classificationPurposeDraft = classificationPurposes([...chosen]); refresh();
          root.querySelector(`[data-m-classification-purpose="${purpose}"]`)?.focus({ preventScroll: true });
        }
        return;
      }
      if (event.target.hasAttribute?.('data-m-classification-mode')) {
        if (!state.classificationLoading && !state.classificationSaving && ['auto', 'creative', 'auxiliary', 'unknown'].includes(event.target.value)) { state.classificationDraft = event.target.value; refresh(); }
        return;
      }
      if (event.target.dataset.assetFolderSort === 'models') { folderSort.set(event.target.value); refresh(); return; }
      if(event.target.dataset.mSelectItem){const id=event.target.dataset.mSelectItem;toggleSelected(id);root.querySelector('[data-m-select-item='+JSON.stringify(id)+']')?.focus();return;}
      if (event.target.hasAttribute?.('data-m-auto-sync') || event.target.dataset.mAutoSync !== undefined) {
        if (!state.sourceBusy) { state.registerAutoSync = !!event.target.checked; refresh(); }
      } else if (event.target.dataset.mSyncSource !== undefined) sourceCivitaiAction(event.target.checked ? 'enable' : 'disable', event.target.dataset.mSyncSource);
      else if (event.target.dataset.mWatchSource !== undefined) sourceWatchAction(event.target.dataset.mWatchSource, !!event.target.checked);
      else if (event.target.dataset.mFolder !== undefined) changeFolderSelection(event.target.dataset.mFolder, event.target.checked);
      else if (event.target.dataset.mFilter) changeFilter(event.target.dataset.mFilter, event.target.value);
    }, { signal });
    root.addEventListener('keydown', event => {
      if(event.key==='Escape'&&state.selected&&!root.querySelector('dialog[open]')){event.preventDefault();closeDetail();return;}
      if (event.target.dataset.mAction !== 'detail-tab' || !['ArrowLeft','ArrowRight','Home','End'].includes(event.key)) return;
      event.preventDefault(); const tabs = state.detail?.remoteOnly?['overview','metadata']:['overview','metadata','sources','file']; const index = tabs.indexOf(state.detailTab);
      state.detailTab = tabs[event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length-1 : (index + (event.key === 'ArrowRight' ? 1 : tabs.length-1)) % tabs.length];
      if(state.detailTab==='sources')void provenance.load(state.detail);
      refresh(); schedulePoll(); root.querySelector(`[data-m-action="detail-tab"][data-value="${state.detailTab}"]`)?.focus();
    }, { signal });
    root.addEventListener('submit', event => {
      const form = event.target.dataset.mForm; if (!form) return; event.preventDefault();
      if (form === 'add-folder') addFolderPath(); else if (form === 'browse') browse(state.browseInput.trim());
    }, { signal });
    root.addEventListener('cancel', event => { const kind = event.target.dataset.mDialog; if (kind) { event.preventDefault(); closeDialog(kind); } }, { signal, capture: true });
    root.addEventListener('close', event => { if (!refreshing && event.target.dataset.mDialog) closeDialog(event.target.dataset.mDialog); }, { signal, capture: true });
    root.addEventListener('error', event => {
      if(handleRelatedPreviewError(event))return;
      const original=event.target.dataset?.mOriginalPreview;if(original){state.originalPreviewFailed.add(original);refresh();return;}
      const id = event.target.dataset?.mPreview, key = event.target.dataset?.mPreviewKey || id; if (!id || state.brokenPreviews.has(key)) return;
      state.brokenPreviews.add(key); event.target.closest('.model-detail-media')?.querySelector('.model-detail-media-caption')?.remove(); event.target.replaceWith(Object.assign(document.createElement('span'), { className: 'model-preview-failed', textContent: tr('previewFailed') }));
    }, { signal, capture: true });
    root.addEventListener('click', event => {
      const target = event.target.closest('button'); if (!target || !root.contains(target) || target.disabled) return;
      const d = target.dataset;
      if(target.hasAttribute('data-asset-close')){closeDetail();return;}
      if(isModelPackage(state.detail)&&['move-asset','delete-asset','file-actions','hash','sync','detail-tab','request-remove-record','confirm-remove-record','send-lora','triggers','metadata-prompt'].includes(d.mAction))return;
      if (d.mSelect) { if(state.selectionMode&&canSelectModelFile(state.items.find(item=>item.id===d.mSelect)))toggleSelected(d.mSelect);else if(isStaged())selectModel(d.mSelect,{origin:target}).catch(()=>{});else selectModel(d.mSelect,{quick:true,history:false,origin:target.closest('.model-library-card')?.querySelector('.asset-cover')||target}); return; }
      if (d.mBrowse !== undefined) { browse(d.mBrowse); return; }
      if (d.mPurpose) { if(d.mPurpose!=='local-ai')return;Object.assign(state,{scope:'classification',group:'all',base:'all',sourceId:'all',folder:''});changeFilter('purpose',d.mPurpose);void loadSources({quiet:true});return; }
      if (d.mGroup) { const purposeChanged=state.purpose!=='all';Object.assign(state,{scope:'classification',purpose:'all',sourceId:'all',folder:'',base:'all'});changeFilter('group',d.mGroup);if(purposeChanged)void loadSources({quiet:true});return; }
      if (d.mBase !== undefined) { const purposeChanged=state.purpose!=='all';Object.assign(state,{scope:'classification',purpose:'all',sourceId:'all',folder:'',group:d.mBaseGroup});changeFilter('base',d.mBase);if(purposeChanged)void loadSources({quiet:true});return; }
      if (d.mSource) { const purposeChanged=state.purpose!=='all';Object.assign(state,{scope:'folders',purpose:'all',group:'all',base:'all',folder:''});const source=state.sources.find(item=>item.id===d.mSource);if(source)modelFolderAncestorKeys(source).forEach(key=>state.expandedModelFolders.add(key));changeFilter('sourceId',d.mSource);if(purposeChanged)void loadSources({quiet:true});return; }
      if (d.mFolderSelect) { const [sourceId,folder]=JSON.parse(d.mFolderSelect),source=state.sources.find(item=>item.id===sourceId);if(source){const purposeChanged=state.purpose!=='all';Object.assign(state,{scope:'folders',purpose:'all',group:'all',base:'all',sourceId});modelFolderAncestorKeys(source,folder).forEach(key=>state.expandedModelFolders.add(key));changeFilter('folder',folder);if(purposeChanged)void loadSources({quiet:true});}return; }
      if (d.mView) { state.view = d.mView === 'small' ? 'small' : 'large'; refresh(); return; }
      switch (d.mAction) {
        case 'quick-details': if(state.selected&&state.quickView){listPosition=captureListPosition();const open=()=>{state.quickView=false;onDetailChange({type:'model',id:state.selected},{origin:quickOrigin});refresh();};if(globalThis.document?.documentElement?.dataset?.uiViewport==='wide'&&!isModelPackage(state.detail)){stageFlip(open,true);}else{open();motion.enter();}}break;
        case 'stage-more': {state.descriptionOpen=!state.descriptionOpen;const body=target.previousElementSibling;if(body?.classList.contains('gallery-prompt-body')){body.style.setProperty('--prompt-full',body.scrollHeight+'px');body.classList.toggle('is-open',state.descriptionOpen);}target.setAttribute('aria-expanded',String(state.descriptionOpen));target.textContent=state.descriptionOpen?ct('Show less','접기'):ct('Show all','전체 보기');break;}
        case 'to-top': toTop(); break;
        case 'use-generation-model': useAsGenerationModel(d.value); break;
        case 'save-classification': void saveClassification(); break;
        case 'reload-classification': void loadClassification(state.selected, { preserveDraft: true }); break;
        case 'selection-mode': state.selectionMode=!state.selectionMode;if(!state.selectionMode)state.selectedIds.clear();refresh();break;
        case 'select-loaded': for(const item of state.items)if(canSelectModelFile(item)&&state.selectedIds.size<500)state.selectedIds.add(item.id);refresh();break;
        case 'clear-selection': state.selectedIds.clear();refresh();break;
        case 'batch-delete': if(selectionAvailable())assetDelete.open(selectedAssets());break;
        case 'batch-remove-records': if(selectionMissing())assetRecordRemoval.open(selectedAssets());break;
        case 'batch-move': if(selectionAvailable())assetMove.open(selectedAssets());break;
        case 'move-asset': if(canManageModelFile(state.detail)&&state.detail.availability==='available')assetMove.open({...state.detail,kind:'model'});break;
        case 'send-lora': if(!state.detailLoading&&canSendLora(state.detail))openLora({modelId:state.detail.id,name:modelTitle(state.detail),file:state.detail.file}); break;
        case 'download-model': if(state.detail?.remoteOnly&&!state.detailLoading)modelDownloads.open(state.detail.civitai.version); break;
        case 'toggle-group': state.collapsedGroups.has(d.value) ? state.collapsedGroups.delete(d.value) : state.collapsedGroups.add(d.value); refresh(); break;
        case 'toggle-model-folder': state.expandedModelFolders.has(d.value) ? state.expandedModelFolders.delete(d.value) : state.expandedModelFolders.add(d.value); refresh(); break;
        case 'toggle-drive': state.collapsedDrives.has(d.value) ? state.collapsedDrives.delete(d.value) : state.collapsedDrives.add(d.value); refresh(); break;
        case 'detail-tab': state.detailTab = d.value;if(d.value==='sources')void provenance.load(state.detail);refresh(); schedulePoll(); break;
        case 'request-remove-record': if (!state.recordBusy && !state.detailLoading && state.selected === d.value && state.detail?.id === d.value && canManageModelFile(state.detail) && state.detail.availability === 'missing') { state.removeRecord = d.value; state.recordError = ''; refresh(); root.querySelector('[data-m-action="cancel-remove-record"]')?.focus(); } break;
        case 'cancel-remove-record': if (!state.recordBusy) { state.removeRecord = ''; state.recordError = ''; refresh(); root.querySelector('[data-m-action="request-remove-record"]')?.focus(); } break;
        case 'confirm-remove-record': removeMissingRecord(d.value); break;
        case 'copy-computed-hash': { const hash = state.detail && computedHashes(state.detail)[Number(d.value)]; if (hash?.digest) copy(hash.digest); break; }
        case 'dismiss-local-summary': if (localSummary.dismiss(state.sources)) { refresh(); root.querySelector('[data-m-action="manage"]')?.focus(); } break;
        case 'dismiss-civitai-summary': if (syncSummary.dismiss(state.sources)) { refresh(); root.querySelector('[data-m-action="manage-civitai"]')?.focus(); } break;
        case 'view-sync-failures': openFailures(d.value); break;
        case 'close-sync-failures': closeDialog('failures'); break;
        case 'refresh-sync-failures': loadFailures(); break;
        case 'more-sync-failures': loadFailures({ append: true }); break;
        case 'review-sync-model': closeDialog('failures'); if(state.manageOpen)closeDialog('sources');selectModel(d.value);break;
        case 'failure-sync-controls': closeDialog('failures');openSyncStatus();break;
        case 'open-composer': navigate('composer', 'image'); break;
        case 'open-tasks': navigate('tasks', 'all'); break;
        case 'civitai-settings': if(!state.sourceBusy)navigate('settings','civitai?returnTo=assets%2Fmodels'); break;
        case 'civitai-key-status': if(!state.sourceBusy&&!state.civitaiStatusLoading)void loadCivitaiStatus(); break;
        case 'manage': state.manageOpen = true; state.sourceActionError = ''; refresh(); void loadCivitaiStatus();root.querySelector(state.sources.length ? '[data-m-registered-heading]' : '[data-m-field="folderPath"]')?.focus(); break;
        case 'toggle-source-details': state.expandedSources.has(d.value) ? state.expandedSources.delete(d.value) : state.expandedSources.add(d.value); refresh(); break;
        case 'manage-civitai': openSyncStatus(); break;
        case 'focus-add-folder': root.querySelector('[data-m-field="folderPath"]')?.focus(); break;
        case 'close-manage': closeDialog('sources'); break;
        case 'browse': browse(state.folderPath.trim() || state.browseInput); break;
        case 'browse-path': browse(d.value); break;
        case 'close-browser': closeDialog('directories'); break;
        case 'choose-directory': if (!state.sourceBusy && state.selectedFolders.length) { closeDialog('directories'); root.querySelector('[data-m-action="register-folders"]')?.focus(); } break;
        case 'remove-folder': changeFolderSelection(d.value, false); break;
        case 'clear-folders': if (!state.sourceBusy) { state.selectedFolders = []; refresh(); } break;
        case 'register-folders': sourceAction('register'); break;
        case 'pause-civitai-source': sourceCivitaiAction('pause', d.value); break;
        case 'resume-civitai-source': sourceCivitaiAction('resume', d.value); break;
        case 'retry-civitai-source': sourceCivitaiAction('retry', d.value); break;
        case 'scan-source': sourceAction('scan', d.value); break;
        case 'pause-source': sourceAction('pause', d.value); break;
        case 'resume-source': sourceAction('resume', d.value); break;
        case 'request-remove': if(state.sources.find(source=>source.id===d.value)?.readOnly)break;state.expandedSources.add(d.value); state.removeSource = d.value; refresh(); break;
        case 'cancel-remove': state.removeSource = ''; refresh(); break;
        case 'confirm-remove': sourceAction('remove', d.value); break;
        case 'refresh': reload(); break;
        case 'close-detail': closeDialog('detail'); break;
        case 'open-preview': if (state.previewChoice || state.detail?.hasPreview || state.detail?.remotePreview) { state.originalPreviewFailed.delete(state.selected);state.previewOpen = true; refresh(); } break;
        case 'close-preview': closeDialog('preview'); break;
        case 'reset-preview': state.previewChoice=null;refresh();break;
        case 'scroll-examples': scrollExamples(Number(d.value)<0?-1:1);break;
        case 'example-image': {const image=exampleImages(state.detail)[Number(d.value)];if(image){state.previewChoice=image;refresh();}break;}
        case 'related-image': {const media=state.related?.items.find(image=>image.id===d.value);if(media)openGallery?.(d.value,{origin:target.querySelector('img')||target,mediaType:media.mediaType||'image'});break;}
        case 'retry-related': if(state.selected)loadRelated(state.selected);break;
        case 'retry-detail': if (state.selected) loadDetail(state.selected); break;
        case 'reset-filters': Object.assign(state, { query: '', purpose: 'all', scope:'classification', group: 'all', sourceId: 'all', folder: '', status: 'all', metadata: 'all', base: 'all' }); clearTimeout(queryTimer); queryTimer = null; resetModelRange(); loadModels();void loadSources({quiet:true}); break;
        case 'load-more': loadMoreModels(); break;
        case 'retry-list': if (!state.listLoading) loadModels({ append: state.listRetry === 'append' }); break;
        case 'delete-asset': if(canManageModelFile(state.detail)&&state.detail.availability==='available')assetDelete.open({...state.detail,kind:'model'}); break;
        case 'file-actions': if(canManageModelFile(state.detail))fileActions.open(state.detail,state.sources); break;
        case 'file-recovery': fileActions.recovery(); break;
        case 'watch-folders': state.manageOpen = true; refresh(); void loadCivitaiStatus();break;
        case 'hash': startHash(d.value); break;
        case 'sync': startSync([d.value]); break;
        case 'sync-page': startSync(state.items.filter(m=>canManageModelFile(m)&&m.availability==='available').map(m=>m.id)); break;
        case 'copy-path': if (state.detail) copy(state.detail.path); break;
        case 'copy-file': if (state.detail) copy(state.detail.file); break;
        case 'copy-hash': if (state.detail?.hash) copy(state.detail.hash); break;
        case 'triggers': if (state.detail?.triggerWords?.length) openPrompt({ positive: state.detail.triggerWords.filter(w => typeof w === 'string').join(', '), negative: '', source: `${modelTitle(state.detail)} · ${tr('triggerWords')}`, sourceReference:{type:'model',id:state.detail.id} }); break;
        case 'metadata-prompt': { const entry = metadataEntries()[Number(d.value)]; if (entry && typeof entry[1] === 'string') openPrompt({ positive: /negative/i.test(entry[0]) ? '' : entry[1], negative: /negative/i.test(entry[0]) ? entry[1] : '', source: `${state.detail.name} · ${entry[0]}`, sourceReference:{type:'model',id:state.detail.id} }); break; }
      }
    }, { signal });
    refresh();if(pendingEnter){pendingEnter=false;motion.enter();}
    const mountedEpoch=epoch,savedPosition=listPosition;let interrupted=false;
    const interruptRestore=()=>{interrupted=true;};
    for(const name of ['wheel','touchstart','pointerdown','keydown'])window.addEventListener?.(name,interruptRestore,{signal,passive:true});
    const restoreMountedList=()=>{if(active(mountedEpoch)&&(!state.selected||state.quickView)&&!interrupted&&listPosition===savedPosition)restoreListPosition();};
    // Route rendering resets the window after mount. Restore in the next
    // microtask and once data settles, unless the user has started interacting.
    queueMicrotask(restoreMountedList);
    reload().then(restoreMountedList).finally(()=>{for(const name of ['wheel','touchstart','pointerdown','keydown'])window.removeEventListener?.(name,interruptRestore);});
  }
  function unmount() {
    resetClassification();
    if(root&&(!state.selected||state.quickView))listPosition=captureListPosition();
    videos.dispose();
    modelDownloads.close();
    assetDelete.close();assetMove.close();assetRecordRemoval.close();provenance.dispose();fileActions.close();if(!pendingEnter)motion.dispose();
    if(!pendingEnter){state.selected='';state.quickView=false;state.detail=null;state.detailError='';state.related=null;state.relatedError='';state.previewChoice=null;state.openingPreview=null;++detailSequence;++relatedSequence;}
    ++epoch; events?.abort(); events = null;
    ++civitaiStatusSequence;state.civitaiStatusLoading=false;
    clearTimeout(pollTimer); clearTimeout(queryTimer); pollTimer = null; queryTimer = null; polling = false;
    clearTimeout(relatedTimer);relatedTimer=null;relatedRequest=null;
    for (const controller of requests) controller.abort(); requests.clear();
    ++listSequence; listRequest?.controller.abort(); listRequest = null; appendRequest = null;
    refreshing = true; root?.querySelectorAll('dialog[open]').forEach(dialog => dialog.close()); refreshing = false;
    root = null; state.sourceBusy = false; state.sourceLoading = false; state.listLoading = false;if(!pendingEnter)state.detailLoading = false;state.relatedLoading=false;state.recordBusy=false;state.removeRecord='';state.recordError='';
    composingQuery = false;
    state.manageOpen = false; state.browserOpen = false; state.previewOpen = false;
    state.failuresOpen = false; state.failuresLoading = false; ++failureSequence;
  }
  function open(id,options={}) {
    const mounted=!!root,promise=selectModel(String(id||''),options);
    if(!mounted&&options.navigate!==false)navigate('assets/models');
    return promise;
  }
  function openRemote(versionId,options={}){return open('civitai:'+versionId,options);}
  return { render, mount, unmount, open, openRemote, closeDetail, openSyncFailures:openFailures, openSyncStatus, hasDetail:()=>!!state.selected&&!state.quickView,
    async refreshLibraryScope() { resetModelRange(); if(root) await reload(); } };

}
