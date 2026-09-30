import { t, getLocale, registerMessages } from './i18n.js';
import { serverMessage } from './api-messages.js';
import { modelsMessages } from './locales/models.js';
import { FAMILY_ORDER, FAMILY_DESCRIPTIONS, classifyModelFamily } from './model-families.js';
import { readModelMetadata } from './model-metadata.js';
import { createModelFileActions } from './model-actions.js';
import { createAssetDelete } from './asset-delete.js';
import { createAssetMove } from './asset-move.js';
import { bindAssetMoveDrag } from './asset-operations.js';
import { createModelProvenance } from './model-provenance.js';
import { createModelDownloadDialog } from './model-download.js';
import { renderAssetDetail, createAssetDetailMotion } from './asset-detail.js';
import { isSourceRunning, sourceProgress, isCivitaiSourceRunning, civitaiSourceProgress, renderSourceProgress, renderAssetProgress, createCivitaiProgressDismissal, createLocalProgressDismissal } from './asset-progress.js';
import { patchAssetCards, patchAssetMedia } from './asset-dom.js';
import { createAssetVideos } from './asset-video.js';
import { renderFolderBrowserEntry } from './folder-browser.js';
import { renderAssetViewSwitch } from './asset-library-controls.js';
import { renderRelatedAssetCard, handleRelatedPreviewError } from './related-assets.js';
import { isMotionReduced } from './motion.js';
registerMessages('models', modelsMessages);

export function createModels({ icon = () => '', escapeHtml, toast = () => {}, navigate = () => {}, openPrompt = () => {}, openGallery, openLora = () => {}, onDetailChange = () => {}, getLibraryScope = () => 'all' }) {
  const esc = value => escapeHtml ? escapeHtml(String(value ?? '')) : String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const tr = (key, values) => t(`models.${Number(values?.count) === 1 && modelsMessages.en[`${key}One`] ? `${key}One` : key}`, values);
  const text = (key, values) => esc(tr(key, values));
  const locale = () => getLocale() === 'ko' ? 'ko-KR' : 'en-US';
  const ct = (en, ko) => getLocale() === 'ko' ? ko : en;
  const state = {
    sources: [], sourcesLoaded: false, sourceError: '', sourceLoading: false,
    items: [], total: 0, facets: { total: null, groups: [], bases: [], statuses: [], familyGroups: [] }, listLoading: false, listError: '', listRetry: 'refresh',
    query: '', group: 'all', sourceId: 'all', status: 'all', metadata: 'all', base: 'all', sort: 'recent', rangeLimit: 60, limit: 60, scope: 'classification', view: 'large', collapsedGroups: new Set(['checkpoints', 'diffusion', 'loras', 'other']), detailTab: 'overview',
    selected: '', detail: null, detailLoading: false, detailError: '', previewOpen: false, syncJob: null, selectionMode:false, selectedIds:new Set(),
    removeRecord: '', recordBusy: false, recordError: '',
    related: null, relatedLoading: false, relatedError: '', previewChoice: null, openingPreview: null,
    manageOpen: false, folderPath: '', selectedFolders: [], folderResults: [], registerAutoSync: true, sourceBusy: false, sourceActionError: '', removeSource: '', expandedSources: new Set(),
    browserOpen: false, browseInput: '', directory: null, directoryLoading: false, directoryError: '',
    failuresOpen: false, failuresLoading: false, failureItems: [], failureTotal: 0, failureSource: '', failureError: '',
    hashPending: new Set(), brokenPreviews: new Set(), originalPreviewFailed: new Set(),
  };
  let root = null;
  let events = null;
  let epoch = 0;
  let sourceSequence = 0;
  let listSequence = 0;
  let listRequest = null;
  let appendRequest = null;
  let detailSequence = 0;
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
  const requests = new Set();
  const button = (label, action, value = '', cls = '', disabled = false, accessibleLabel = '') => `<button type="button" class="button ${cls}" data-m-action="${esc(action)}" data-value="${esc(value)}" ${accessibleLabel ? `aria-label="${esc(accessibleLabel)}" title="${esc(accessibleLabel)}"` : ''} ${disabled ? 'disabled' : ''}>${label}</button>`;
  const option = (value, label, selected) => `<option value="${esc(value)}" ${value === selected ? 'selected' : ''}>${esc(label)}</option>`;
  const alert = text => text ? `<div class="model-notice error" role="alert">${esc(serverMessage(text))}</div>` : '';
  const formatBytes = value => {
    const n = Number(value); if (!Number.isFinite(n) || n < 0) return '—';
    if (n < 1024) return `${n} B`;
    const units = ['KB', 'MB', 'GB', 'TB']; const i = Math.min(3, Math.floor(Math.log(n) / Math.log(1024)) - 1);
    return `${(n / 1024 ** (i + 1)).toLocaleString(locale(), { maximumFractionDigits: 1 })} ${units[i]}`;
  };
  const formatDate = value => { if (!value) return '—'; const date = new Date(value); return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString(locale()); };
  const facts = entries => `<dl class="facts model-facts">${entries.map(([label, value]) => `<div><dt>${esc(label)}</dt><dd>${esc(value || '—')}</dd></div>`).join('')}</dl>`;
  const idPath = id => encodeURIComponent(String(id));
  const detailData = value => value?.item || value?.model || value;
  const fileActions=createModelFileActions({escapeHtml:esc,toast,onApplied:()=>reload()});
  async function assetsChanged(assets){if(!root)return;for(const asset of assets)state.selectedIds.delete(asset.id);if(assets.some(asset=>asset.id===state.selected))await closeDetail();if(root)await reload();}
  const assetDelete=createAssetDelete({escapeHtml:esc,toast,onApplied:assetsChanged});
  const assetMove=createAssetMove({escapeHtml:esc,toast,onApplied:assetsChanged});
  const provenance=createModelProvenance({getItem:()=>state.detail,onChange:()=>refresh(),onApplied:async id=>{if(root&&state.selected===id){await loadDetail(id,{quiet:true});if(root)await loadModels({quiet:true});}},openModel:id=>open(id),toast,request:(path,method,body)=>api(path,{method,body})});
  const selectedAssets=()=>state.items.filter(item=>state.selectedIds.has(item.id)).map(item=>({...item,kind:'model'}));
  const selectionAvailable=()=>state.selectedIds.size>0&&selectedAssets().length===state.selectedIds.size&&selectedAssets().every(item=>item.availability==='available'&&!item.remoteOnly);
  function toggleSelected(id){if(state.selectedIds.has(id))state.selectedIds.delete(id);else if(state.selectedIds.size<500)state.selectedIds.add(id);else toast(ct('Select at most 500 files.','최대 500개 파일을 선택할 수 있습니다.'));refresh();}
  function selectionBar(){const count=state.selectedIds.size;return `<div class="model-selection-bar" ${state.selectionMode?'':'hidden'}><strong>${count} ${ct('selected','개 선택됨')}</strong>${button(ct('Select loaded','불러온 항목 선택'),'select-loaded')}${button(ct('Clear selection','선택 해제'),'clear-selection','','',!count)}<span class="model-selection-spacer"></span>${button(ct('Move…','이동…'),'batch-move','','',!selectionAvailable())}${button(ct('Delete…','삭제…'),'batch-delete','','asset-delete-danger',!selectionAvailable())}</div>`;}
  const modelDownloads=createModelDownloadDialog({escapeHtml:esc,toast,navigate,openOwned:id=>open(id)});
  const motion=createAssetDetailMotion({getRoot:()=>root});
  const videos=createAssetVideos({getRoot:()=>root});
  const syncSummary = createCivitaiProgressDismissal();
  const localSummary = createLocalProgressDismissal({ storageKey: 'awiw.models.dismissed-local-summary.v1' });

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
      if (!response.ok) throw new Error(serverMessage(data?.error?.message) || tr('requestFailed', { status: response.status }));
      if (data === null && response.status !== 204) throw new Error(tr('unreadableResponse'));
      return data;
    } finally { requests.delete(controller); }
  }
  const active = token => root && token === epoch;
  const isAbort = error => error?.name === 'AbortError';
  function sourceFor(item) { return state.sources.find(s => s.id === item.sourceId); }
  function folderFor(item) { return item.folder || sourceFor(item)?.name || String(item.path || '').replace(/[\\/][^\\/]+$/, ''); }
  function itemStatus(item) {
    const source = sourceFor(item);
    if (item.refreshState === 'refreshing') return tr('refreshingCache');
    if (item.refreshState === 'stale') return tr('staleCache');
    if (source?.status === 'error' || item.sourceStatus === 'error') return tr('staleItem');
    if (source?.status === 'scanning' || item.sourceStatus === 'scanning') return tr('scanningItem');
    return tr(['available', 'missing', 'unverified'].includes(item.availability) ? item.availability : 'unverified');
  }
  const previewKey = item => item.id + ':' + (item.previewRevision || item.remotePreview || '');
  const remotePreviewLabel = item => ({civarchive:'CivArchive',huggingface:'Hugging Face',civitai:'Civitai'}[item.remotePreviewSource] || 'Civitai');
  const isVideo = media => media?.type === 'video' && typeof media.videoUrl === 'string' && media.videoUrl.startsWith('/api/civitai/media/');
  const coverMedia = item => !item.hasPreview && isVideo(item.remoteMedia) ? item.remoteMedia : null;
  function videoPreview(media, detail = false) {
    const poster = media.posterUrl || media.previewUrl || '';
    const key = [detail ? 'detail' : 'hover', media.videoUrl, poster, getLocale()].join('|');
    const dimensions = [Number(media.width), Number(media.height)];
    const ratio = detail && dimensions.every(value => Number.isFinite(value) && value > 0) ? ` style="aspect-ratio:${dimensions[0]}/${dimensions[1]}"` : '';
    return `<span class="asset-video ${detail ? 'asset-video-detail' : 'asset-video-card'}" data-asset-video-holder data-asset-media-key="${esc(key)}" data-video-state="poster"${ratio}><span class="asset-video-placeholder">${icon('image')}<span>${text('video')}</span></span>${poster ? `<img class="${detail ? 'model-detail-preview' : 'asset-image'} asset-video-poster" src="${esc(poster)}" alt="" loading="${detail ? 'eager' : 'lazy'}">` : ''}<video data-asset-video="${detail ? 'detail' : 'hover'}" data-video-src="${esc(media.videoUrl)}" ${poster ? `poster="${esc(poster)}"` : ''} preload="none" muted playsinline ${detail ? `controls aria-label="${text('videoPreview')}"` : 'loop tabindex="-1" aria-hidden="true"'}></video>${detail ? `<button type="button" class="button asset-video-play" data-video-play>${icon('play')} ${text('playVideo')}</button><span class="asset-video-error" role="status">${text('videoUnavailable')}</span>` : `<span class="model-video-badge" title="${text('videoHoverHint')}">▶ ${text('video')}</span>`}</span>`;
  }
  function preview(item, detail = false) {
    if (coverMedia(item)) return videoPreview(coverMedia(item), detail);
    if ((!item.hasPreview && !item.remotePreview) || state.brokenPreviews.has(previewKey(item))) return `<div class="no-preview ${detail ? 'detail-no-preview' : ''}">${icon('box')}<small>${text('noPreview')}</small></div>`;
    return `<img class="${detail ? 'model-detail-preview' : 'asset-image'}" data-m-preview="${esc(item.id)}" data-m-preview-key="${esc(previewKey(item))}" src="${item.hasPreview ? `/api/models/${idPath(item.id)}/preview${item.previewRevision ? "?v=" + idPath(item.previewRevision) : ""}` : esc(item.remotePreview)}" alt="${detail ? esc(item.name) : ''}" loading="${detail?'eager':'lazy'}">`;
  }
  // Local filenames are stable identities; training output names are metadata.
  function modelTitle(item) { return item.displayName || item.name || item.file; }
  function familyLabel(item) { return item.family || 'OTHER'; }
  function familyName(code) { return code === 'OTHER' ? tr('other') : FAMILY_DESCRIPTIONS[code] || code; }
  function cardSubtitle(item) { return item.metadataSummary?.version || (item.base && item.base !== 'Unknown' ? item.base : familyLabel(item)); }
  function itemWarning(item) { return item.availability !== 'available' || sourceFor(item)?.status === 'error' || ['refreshing','stale'].includes(item.refreshState); }
  function compactFacts(entries) {
    const present = entries.filter(([, value]) => value !== undefined && value !== null && String(value).trim() !== '');
    return present.length ? `<dl class="model-compact-facts">${present.map(([label, value]) => `<div><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`).join('')}</dl>` : '';
  }
  function baseLabel(item) { return !item.base || /^unknown$/i.test(item.base) ? tr('unknownBase') : item.base; }
  function baseHint(item) {
    if (!item.baseSource || item.baseSource === 'unknown') return tr('unknownBase');
    const source = tr(item.baseSource || 'unknown');
    return item.baseConfidence === 'inferred' ? tr('inferredBase', { source, evidence: item.baseEvidence || item.base }) : tr('declaredBase', { source });
  }
  function groupLabel(id, fallback) { return ['all', 'checkpoints', 'diffusion', 'loras', 'other'].includes(id) ? tr(id === 'all' ? 'allModels' : id) : fallback || id; }
  function scopeRail() {
    // Use the complete scope total, independent of the selected category.
    const allCount = Number.isInteger(state.facets.total) ? state.facets.total : (state.facets.familyGroups.length ? state.facets.familyGroups : state.facets.groups.filter(g => g.id !== 'all')).reduce((n, g) => n + Number(g.count || 0), 0);
    let rows;
    if (state.scope === 'classification') {
      rows = `<button type="button" class="model-all-scope" data-m-group="all" aria-pressed="${state.group === 'all' && state.base === 'all'}"><strong>${text('allModels')}</strong><span>${allCount}</span></button>`;
      rows += state.facets.groups.filter(g => g.id !== 'all').map(g => {
        const bases = (FAMILY_ORDER[g.id] || []).filter(family => family !== 'OTHER').map(family => ({ family, count: (state.facets.familyGroups || []).find(b => b.group === g.id && b.family === family)?.count || 0 }));
        const expanded = !state.collapsedGroups.has(g.id);
        return `<section class="model-scope-group"><div class="model-scope-type"><button type="button" class="model-scope-disclosure" data-m-action="toggle-group" data-value="${esc(g.id)}" aria-expanded="${expanded}" aria-label="${text(expanded ? 'collapseGroup' : 'expandGroup', { name: groupLabel(g.id, g.label) })}" ${!bases.length ? 'disabled' : ''}>${icon(expanded ? 'chevron-down' : 'chevron-right')}</button><button type="button" data-m-group="${esc(g.id)}" aria-pressed="${state.group === g.id && state.base === 'all'}"><strong>${esc(groupLabel(g.id, g.label))}</strong><span>${Number(g.count || 0)}</span></button></div>${expanded && bases.length ? `<div class="model-base-children">${bases.map(b => `<button type="button" data-m-base="${esc(b.family)}" data-m-base-group="${esc(g.id)}" title="${esc(familyName(b.family))}" aria-pressed="${state.group === g.id && state.base === b.family}" ${b.count ? '' : 'disabled'}><strong>${esc(b.family)}</strong><span>${Number(b.count)}</span></button>`).join('')}</div>` : ''}</section>`;
      }).join('');
    } else rows = `<button type="button" data-m-source="all" aria-pressed="${state.sourceId === 'all'}"><strong>${text('allFolders')}</strong><span>${state.sources.length}</span></button>${state.sources.map(s => `<button type="button" data-m-source="${esc(s.id)}" data-asset-move-source="${esc(s.id)}" data-asset-move-path="" aria-pressed="${state.sourceId === s.id}" title="${esc(s.path)}"><strong class="model-folder-label">${esc(s.name || s.path)}<small>${esc(s.path)}</small></strong><span>${Number(s.modelCount || 0)}</span></button>`).join('')}`;
    return `<div class="segmented"><button type="button" data-m-scope="classification" aria-pressed="${state.scope === 'classification'}">${text('classification')}</button><button type="button" data-m-scope="folders" aria-pressed="${state.scope === 'folders'}">${text('folders')}</button></div><div class="scope-options model-scope-options">${rows}</div><p class="rail-footnote">${text(state.scope === 'classification' && state.group === 'other' ? 'otherCategoryHint' : 'libraryHint')}</p>`;
  }
  function badges(item) {
    return `<div class="model-overlay-top"><span class="model-badge model-kind-badge">${esc((item.kind || 'OTHER').toUpperCase())}</span><span class="model-badge model-base-badge" title="${esc(familyName(familyLabel(item)))}">${esc(familyLabel(item))}</span></div>${itemWarning(item) ? `<div class="model-overlay-bottom"><span class="model-badge model-warning-badge">${esc(itemStatus(item))}</span></div>` : ''}${item.remotePreview && !item.hasPreview ? '<span class="model-badge model-civitai-badge">'+esc(remotePreviewLabel(item))+'</span>' : ''}`;
  }
  function cards() {
    if (state.listLoading && !state.items.length) return `<div class="empty-state" role="status">${icon('rotate-ccw')}<h2>${text('loadingModels')}</h2></div>`;
    if (state.listError && !state.items.length) return `<div class="empty-state">${icon('box')}<h2>${text('failedModels')}</h2><p>${esc(state.listError)}</p>${button(tr('retry'), 'refresh')}</div>`;
    if (!state.items.length) {
      const filtered = state.query || state.group !== 'all' || state.sourceId !== 'all' || state.status !== 'all' || state.metadata !== 'all' || state.base !== 'all';
      const scanning = state.sources.some(isSourceRunning);
      return `<div class="empty-state">${icon(scanning ? 'rotate-ccw' : 'search')}<h2>${text(scanning ? 'scanningTitle' : filtered ? 'noMatches' : 'emptyModels')}</h2><p>${text(scanning ? 'scanningHint' : filtered ? 'noMatchesHint' : 'emptyModelsHint')}</p>${button(tr(filtered ? 'resetFilters' : 'manageFolders'), filtered ? 'reset-filters' : 'manage')}</div>`;
    }
    return state.items.map(item => `<article class="asset-card model-library-card ${state.selectedIds.has(item.id)?'batch-selected':''}" draggable="${item.availability==='available'}" data-model-card="${esc(item.id)}">
      ${state.selectionMode?`<label class="model-select-box"><input type="checkbox" data-m-select-item="${esc(item.id)}" aria-label="${ct('Select','선택')} ${esc(modelTitle(item))}" ${state.selectedIds.has(item.id)?'checked':''}></label>`:''}
      <button type="button" class="asset-cover" data-video-hover data-m-select="${esc(item.id)}" aria-label="${text('detailsLabel', { name: modelTitle(item) })}${coverMedia(item) ? ' · ' + text('videoHoverHint') : ''}">${preview(item)}${badges(item)}<span class="selection-indicator">${icon('check')}</span></button>
      <div class="asset-card-details"><button type="button" class="asset-name" data-m-select="${esc(item.id)}" title="${esc(modelTitle(item))}">${esc(modelTitle(item))}</button><div class="model-card-subtitle" title="${esc(cardSubtitle(item))}">${esc(cardSubtitle(item))}</div>
      <div class="model-list-classification" title="${esc(item.file)}">${esc(item.kind)} · ${esc(familyLabel(item))} · ${esc(item.file)}</div>${state.view === 'list' && itemWarning(item) ? `<span class="model-list-warning">${esc(itemStatus(item))}</span>` : ''}</div>
      ${state.view === 'list' ? `<div class="model-list-folder" title="${esc(item.folder)}">${esc(item.folder || '—')}</div><div class="model-list-size">${formatBytes(item.sizeBytes)}</div><div class="model-list-date">${esc(formatDate(item.modifiedAt))}</div>` : ''}</article>`).join('');
  }
  function metadataEntries() {
    const metadata = state.detail?.metadata;
    return metadata && typeof metadata === 'object' && !Array.isArray(metadata) ? Object.entries(metadata) : [];
  }
  function metadataText(value) {
    try {
      const parsed = typeof value === 'string' ? JSON.parse(value) : value;
      return parsed && typeof parsed === 'object' ? JSON.stringify(parsed, null, 2) : String(value);
    } catch { return String(value ?? ''); }
  }
  function computedHashes(item) { return item.hashes?.length ? item.hashes : item.hash ? [{ algorithm: 'SHA-256', digest: item.hash, status: 'ready', source: 'computed' }] : []; }
  function missingRecordNotice(item) {
    if (item.remoteOnly || item.availability !== 'missing' || state.detailLoading || state.detail?.id !== item.id) return '';
    const confirming = state.removeRecord === item.id;
    return `<section class="model-missing-record" aria-label="${text('missingRecordTitle')}"><h3>${text(confirming ? 'removeRecordQuestion' : 'missingRecordTitle')}</h3><p>${text(confirming ? 'removeRecordHint' : 'missingRecordHint')}</p>${confirming ? `<p class="model-path folder-source-path">${esc(item.path || item.file)}</p><p class="small muted">${text('removeRecordReturnHint')}</p>` : ''}${alert(state.recordError)}<div class="toolbar">${confirming ? button(text('cancel'), 'cancel-remove-record', item.id, 'subtle', state.recordBusy) + button(text(state.recordBusy ? 'removingRecord' : 'confirmRemoveRecord'), 'confirm-remove-record', item.id, '', state.recordBusy) : button(text('removeLibraryRecord'), 'request-remove-record', item.id)}</div></section>`;
  }
  function overview(item) {
    const summary = item.metadataSummary || {};
    const words = Array.isArray(item.triggerWords) ? item.triggerWords.filter(w => typeof w === 'string' && w.trim()).slice(0, 80) : [];
    const remote=item.civitai||{},v=remote.version;
    return `${!item.remoteOnly?'<div class="model-provenance-shortcut">'+button(ct('Manage model sources','모델 출처 관리'),'detail-tab','sources','small-button')+'<small>'+ct('Civitai · Hugging Face · CivArchive','Civitai · Hugging Face · CivArchive')+'</small></div>':''}<section class="model-info-section"><div class="panel-title"><h3>Civitai</h3><span class="status-pill">${esc(({matched:ct('Matched','일치 확인'),'not-checked':ct('Not checked','조회 전'),checking:ct('Checking','조회 중'),'no-match':ct('No public match','공개 결과 없음'),unavailable:ct('Last known match','마지막 확인 정보'),stale:ct('File changed','파일 변경'),error:ct('Sync failed','동기화 실패'),cached:tr('cachedModel')})[remote.status]||remote.status||ct('Not checked','조회 전'))}</span></div>${v?compactFacts([['Model ID',v.modelId],['Version ID',v.id],['File ID',remote.fileId],['AIR',v.air],[ct('Checked','조회 시각'),formatDate(remote.checkedAt)]]):''}${remote.error?`<p class="small muted">${esc(remote.error)}</p>`:''}${!item.remoteOnly?button(ct('Sync Civitai metadata','Civitai 메타데이터 동기화'),'sync',item.id,'',!!state.syncJob||item.availability!=='available'):''}${state.syncJob&&!item.remoteOnly?`<p class="small muted">${ct('Synchronization is running. Progress is available in Tasks.','동기화 중입니다. Tasks에서 진행 상태를 확인할 수 있습니다.')}</p>`:''}</section><section class="model-info-section"><h3>${text('modelIdentity')}</h3>${compactFacts([[tr('baseModel'), v?.baseModel||baseLabel(item)], [tr('format'), item.format], [tr('version'), summary.version], [tr('creator'), summary.creator]])}</section>
      ${words.length ? `<section class="model-info-section"><div class="panel-title"><h3>${text('triggerWords')}</h3>${button(icon('feather') + text('useCompose'), 'triggers', '', 'small-button')}</div><div class="model-word-list">${words.map(word => `<span>${esc(word)}</span>`).join('')}</div></section>` : ''}
      ${summary.description ? `<section class="model-info-section"><h3>${text('description')}</h3>${item.provenancePrimary?.provider==='civarchive'?`<p class="model-section-note">${ct('CivArchive · Shared model/version listing; not a snapshot from this file’s upload date.','CivArchive · 모델·버전 공통 페이지 정보이며, 이 파일의 업로드 시점에 고정된 설명은 아닙니다.')}</p>`:''}<p class="model-description">${esc(summary.description)}</p></section>` : ''}
      ${summary.tags?.length ? `<section class="model-info-section"><h3>${text('tags')}</h3><div class="model-word-list">${summary.tags.slice(0, 40).map(tag => `<span>${esc(tag)}</span>`).join('')}</div></section>` : ''}
      ${item.remoteOnly?`<p class="model-section-note">${text('remoteOnlyHelp')}</p>`:`<section class="model-info-section"><h3>${text('localFile')}</h3>${facts([[tr('filenameLabel'), item.file], [tr('folder'), folderFor(item)]])}${compactFacts([[tr('size'), formatBytes(item.sizeBytes)], [tr('modified'), formatDate(item.modifiedAt)]])}</section>`}`;
  }
  function fileDetails(item) {
    const hashes = computedHashes(item);
    const running = state.hashPending.has(item.id) || item.hashStatus === 'hashing';
    const label = running ? 'computing' : item.hash && Number(item.hashProfileVersion || 0) < 2 ? 'completeHashes' : item.hash ? 'recheckHashes' : 'computeHashes';
    return `${facts([[tr('filenameLabel'), item.file], [tr('folder'), folderFor(item)], [tr('filePath'), item.path], [tr('size'), formatBytes(item.sizeBytes)], [tr('modified'), formatDate(item.modifiedAt)], [tr('format'), item.format || item.extension]])}<div class="toolbar">${button(tr('copyPath'), 'copy-path', '', 'small-button')}${button(tr('copyFilename'), 'copy-file', '', 'small-button')}${button(ct('Manage file','파일 관리'),'file-actions','','small-button',item.availability!=='available')}</div><section class="detail-section"><div class="panel-title"><h3>${text('hashes')}</h3><span class="model-provenance">${text('computed')}</span></div>${hashes.length ? `<div class="model-hash-list">${hashes.map((hash, index) => `<div class="model-hash-row"><strong>${esc(hash.algorithm)}</strong><code>${esc(hash.digest || serverMessage(hash.error) || tr(hash.status === 'unavailable' ? 'unavailableHash' : 'notComputed'))}</code>${hash.digest ? button(icon('copy') + `<span class="model-sr-only">${text('copy')} ${esc(hash.algorithm)}</span>`, 'copy-computed-hash', index, 'small-button', false, tr('copyAlgorithm', { algorithm: hash.algorithm })) : ''}</div>`).join('')}</div>` : `<p class="muted small">${text(running ? 'computing' : 'notComputed')}</p>`}${item.hashError ? alert(item.hashError) : ''}${running ? '' : hashEnrichmentHint(item)}${button(tr(label), 'hash', item.id, '', running || item.availability !== 'available')}<p class="muted small">${text('hashHint')}</p></section>${item.declaredHashes?.length ? `<section class="detail-section"><h3>${text('recordedHashes')}</h3><p class="model-provenance">${text('recordedHashHint')}</p>${item.declaredHashes.map(hash => `<div class="model-declared-hash"><strong>${esc(hash.algorithm)}</strong><code>${esc(hash.digest)}</code><small>${esc(hash.file || hash.source)}</small></div>`).join('')}</section>` : ''}`;
  }
  function metadataDetails(item) {
    if(item.remoteOnly){const version=item.civitai.version;return '<section class="model-info-section"><h3>'+text('cachedModel')+'</h3>'+compactFacts([['Model ID',version.modelId],['Version ID',version.id],['AIR',version.air],[tr('type'),version.type],[tr('baseModel'),version.baseModel],[tr('creator'),version.creator],[tr('version'),version.name],[tr('modified'),formatDate(version.updatedAt)]])+'</section>'+(version.files?.length?'<section class="model-info-section"><h3>'+text('civitaiFiles')+'</h3>'+version.files.map(file=>'<div class="model-provider-file"><strong>'+esc(file.name)+'</strong>'+compactFacts([[tr('format'),file.format],[tr('precision'),file.precision],[tr('size'),formatBytes(file.sizeKB*1024)],['File ID',file.id]])+'</div>').join('')+'</section>':'');}

    const entries = metadataEntries();
    const sources = item.metadataSources || [];
    const readable = readModelMetadata(item, locale());
    if (item.metadataSummary?.title && item.metadataSummary.title !== modelTitle(item)) {
      let model = readable.sections.find(section => section.id === 'model');
      if (!model) { model = { id: 'model', titleKey: 'metadataModel', rows: [] }; readable.sections.unshift(model); }
      model.rows.unshift({labelKey: 'recordedTitle', value: item.metadataSummary.title});
    }
    const groups = readable.sections.map(section => {
      const content = compactFacts(section.rows.map(row => [tr(row.labelKey), row.value]));
      return section.id === 'optimization' ? `<details class="model-metadata-item model-info-disclosure"><summary>${text(section.titleKey)}</summary>${content}</details>` : `<section class="model-info-section"><h3>${text(section.titleKey)}</h3>${content}</section>`;
    }).join('');
    const datasets = readable.datasets.length ? `<section class="model-info-section"><h3>${text('trainingDatasets')}</h3><div class="model-table-scroll"><table class="model-metadata-table"><thead><tr><th>${text('dataset')}</th><th>${text('images')}</th><th>${text('repeats')}</th></tr></thead><tbody>${readable.datasets.map(d => `<tr><td>${esc(d.name)}</td><td>${esc(d.images ?? '—')}</td><td>${esc(d.repeats ?? '—')}</td></tr>`).join('')}</tbody></table></div></section>` : '';
    const buckets = readable.buckets.length ? `<details class="model-metadata-item"><summary>${text('resolutionBuckets')} <small>${readable.buckets.length}</small></summary><div class="model-table-scroll"><table class="model-metadata-table"><thead><tr><th>${text('resolution')}</th><th>${text('samples')}</th></tr></thead><tbody>${readable.buckets.map(b => `<tr><td>${esc(b.resolution)}</td><td>${esc(b.count ?? '—')}</td></tr>`).join('')}</tbody></table></div></details>` : '';
    const tags = readable.tags.length ? `<details class="model-metadata-item model-info-disclosure"><summary>${text('trainingTags')} <small>${readable.tags.length}</small></summary><p class="model-section-note">${text('trainingTagsHint')}</p><div class="model-word-list model-training-tags">${readable.tags.map(tag => `<span>${esc(tag.name)} <b>${esc(tag.count)}</b></span>`).join('')}</div></details>` : '';
    const notes = readable.notes.length ? `<section class="model-info-section"><h3>${text('notes')}</h3>${readable.notes.map(note => `<p class="model-description">${esc(note)}</p>`).join('')}</section>` : '';
    const raw = entries.map(([key, value], index) => {
      const valueText = metadataText(value) ?? '';
      const usable = typeof value === 'string' && /prompt|description|caption|trigger|trained/i.test(key) && valueText.trim() && valueText.length <= 20000;
      return `<details class="model-metadata-item"><summary>${esc(key)}</summary><pre>${esc(valueText.slice(0, 8000))}${valueText.length > 8000 ? '\n' + text('textLimit') : ''}</pre>${usable ? button(tr('useText'), 'metadata-prompt', index, 'small-button') : ''}</details>`;
    }).join('');
    return `${item.metadataError ? alert(item.metadataError) : ''}${groups}${datasets}${buckets}${tags}${notes}
      ${!entries.length && !groups && !datasets && !buckets && !tags && !notes ? `<p class="muted small">${text('noMetadata')}</p>` : ''}
      <details class="model-metadata-item model-source-disclosure"><summary>${text('metadataSources')}</summary>
        ${facts([[tr('family'), `${familyLabel(item)} · ${familyName(familyLabel(item))}`], [tr('familyEvidence'), item.familyEvidence], [tr('baseEvidenceLabel'), baseHint(item)], [tr('recordedBase'), item.metadataSummary?.baseModel]])}
        ${sources.map(source => `<div class="model-metadata-source"><strong>${esc(tr(source.kind || 'unknown'))}</strong><small>${esc(source.file)}</small>${source.error ? alert(source.error) : ''}</div>`).join('')}<p class="model-section-note">${text('metadataHint')}</p></details>
      <details class="model-raw-metadata model-metadata-item"><summary>${text('rawMetadata')} <small>${text('rawFields', { count: entries.length })}</small></summary>${raw || `<p class="muted small">${text('noMetadata')}</p>`}</details>`;
  }
  function exampleImages(item){return(item?.civitai?.version?.images||[]).filter(image=>isVideo(image)||image.type==='image'&&typeof image.previewUrl==='string'&&image.previewUrl.startsWith('/api/civitai/media/'));}
  function exampleStrip(item){
    const examples=exampleImages(item),choice=state.previewChoice;
    return '<section class="model-example-section" aria-label="'+text('civitaiExamples')+'"><div class="model-example-heading"><h3>'+text('civitaiExamples')+(examples.length?' <small>'+examples.length+'</small>':'')+'</h3>'+(examples.length?'<div class="model-example-navigation">'+button('<span aria-hidden="true">‹</span>','scroll-examples','-1','icon-button',false,tr('previousExamples'))+button('<span aria-hidden="true">›</span>','scroll-examples','1','icon-button',false,tr('nextExamples'))+'</div>':'')+'</div>'+
      (examples.length?'<div id="model-example-strip" class="model-example-strip" data-m-example-strip tabindex="0" role="group" aria-label="'+text('civitaiExamples')+'">'+examples.map((image,index)=>{
        const selected=!!choice&&(choice.videoUrl||choice.previewUrl)===(image.videoUrl||image.previewUrl),poster=image.posterUrl||image.previewUrl;
        return '<button type="button" class="model-example-thumbnail'+(selected?' is-current':'')+'" data-m-action="example-image" data-value="'+index+'" aria-pressed="'+selected+'" aria-label="'+text('viewExample',{count:index+1})+(isVideo(image)?' · '+text('video'):'')+'" title="'+text('viewExample',{count:index+1})+'">'+(poster?'<img src="'+esc(poster)+'" alt="" loading="lazy" decoding="async" data-related-preview>':'')+'<span class="asset-related-placeholder" '+(poster?'hidden':'')+'>'+icon('image')+'</span>'+(isVideo(image)?'<span class="model-example-video" aria-hidden="true">▶</span>':'')+'</button>';
      }).join('')+'</div>':'<p class="model-section-note">'+text('noCivitaiExamples')+'</p>')+'</section>';
  }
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
  const canSendLora=item=>!!item&&!item.remoteOnly&&item.group==='loras'&&item.availability==='available';
  function detailPreview(item){return state.previewChoice?(isVideo(state.previewChoice)?videoPreview(state.previewChoice,true):'<img class="model-detail-preview" src="'+esc(state.previewChoice.previewUrl)+'" alt="'+text('civitaiExample')+'" data-m-example-preview loading="eager">'):preview(item,true);}
  function fullPreview(item){
    if(state.previewChoice||item.remoteOnly||!item.hasPreview)return detailPreview(item);
    if(state.originalPreviewFailed.has(item.id))return '<p class="model-section-note">'+text('originalPreviewUnavailable')+'</p>'+detailPreview(item);
    return '<img class="model-detail-preview" data-m-original-preview="'+esc(item.id)+'" src="/api/models/'+idPath(item.id)+'/preview?original=1'+(item.previewRevision?'&amp;v='+idPath(item.previewRevision):'')+'" alt="'+esc(item.name)+'" loading="eager">';
  }
  function hashEnrichmentHint(item) {
    const enrichment = item.hashEnrichment;
    if (!item.hash || Number(item.hashProfileVersion || 0) >= 2 || !enrichment) return '';
    const key = { pending: 'extraHashesPending', running: 'extraHashesRunning', error: 'extraHashesError', unavailable: 'extraHashesUnavailable' }[enrichment.status];
    if (!key) return '';
    return `<p class="muted small model-section-note" data-m-hash-enrichment="${esc(enrichment.status)}">${text(key)}${enrichment.error && ['error', 'unavailable'].includes(enrichment.status) ? ` <span>${esc(serverMessage(enrichment.error))}</span>` : ''}</p>`;
  }
  function relatedReadiness(related){
    const index=related?.relationIndex;if(!index)return '';
    const amount=value=>Math.max(0,Number(value)||0),pending=amount(index.pending),failed=amount(index.failed),total=amount(index.total),done=amount(index.completed)+failed;
    const cached=related.items?.some(image=>image.stale);
    if(!pending&&!failed&&!cached)return '';
    return '<div class="model-related-preparation" role="status">'+(pending?'<div class="asset-progress-stage"><div><span>'+text('relatedPreparing')+'</span><span>'+text('relatedPreparedCount',{done:done.toLocaleString(locale()),total:total.toLocaleString(locale())})+'</span></div><progress max="'+Math.max(1,total)+'" value="'+Math.min(done,total)+'" aria-label="'+text('relatedPreparing')+'"></progress></div>':'')+'<p class="model-section-note">'+text(pending?'relatedPreparingHelp':cached?'relatedCachedHelp':'relatedFailed',{count:failed.toLocaleString(locale())})+(pending&&failed?' '+text('relatedFailed',{count:failed.toLocaleString(locale())}):'')+'</p></div>';
  }
  function relatedContent(item){
    const related=state.related;
    const evidence=confidence=>tr(confidence==='exact'?'relatedExact':confidence==='resource'?'relatedResource':'relatedCandidate');
    const local=(item?.remoteOnly||String(state.selected).startsWith('civitai:'))?'<p class="model-section-note">'+text('remoteOnlyHelp')+'</p>':
     (state.relatedLoading?'<p class="model-section-note" role="status">'+text('loadingRelated')+'</p>':'')+alert(state.relatedError)+relatedReadiness(related)+
     (related?.items?.length?'<div class="asset-related-list model-related-grid">'+related.items.map(image=>renderRelatedAssetCard({title:image.file,preview:image.thumbnailUrl||(image.mediaType==='video'?'':image.previewUrl),status:image.confidence==='candidate'?evidence(image.confidence):'',state:'image',actionAttributes:openGallery?'data-m-action="related-image" data-value="'+esc(image.id)+'"':'',actionLabel:image.file,icon})).join('')+'</div>':!state.relatedLoading&&!state.relatedError&&!related?.relationIndex?.pending?'<p class="model-section-note">'+text('noRelatedImages')+'</p>':'')+
     (related?.coverage?'<p class="model-section-note model-related-coverage">'+text('relatedCoverage',{read:related.coverage.metadataReadImages,total:related.coverage.indexedImages})+(related.total>related.items.length?' '+text('relatedShowing',{count:related.items.length,total:related.total}):'')+'</p>':'')+
     (state.relatedError?button(tr('retry'),'retry-related','','small-button'):'');
    return '<section class="model-related-section"><h3>'+text('localGalleryImages')+'</h3>'+local+'</section>';
  }
  function detailContent() {
    const item=state.detail||state.items.find(item=>item.id===state.selected),remote=String(state.selected).startsWith('civitai:');
    const canPreview=item&&(state.previewChoice||((item.hasPreview||item.remotePreview)&&!state.brokenPreviews.has(previewKey(item))));
    const detailVideo = item && isVideo(state.previewChoice || coverMedia(item));
    const opening=state.detailLoading&&state.openingPreview;
    const pendingVisual=opening?'<div class="model-detail-media"><img class="model-detail-preview model-transition-preview" data-m-transition-preview src="'+esc(opening.src)+'" width="'+opening.width+'" height="'+opening.height+'" alt="" loading="eager"></div>':'<div class="no-preview detail-no-preview">'+icon('box')+'</div>';
    const visual=item?'<div class="model-detail-media">'+(canPreview&&!detailVideo?'<button type="button" class="model-hero-preview" data-m-action="open-preview" aria-label="'+text('openPreview')+'">'+detailPreview(item)+'</button>':detailPreview(item))+'</div>'+
      '<div class="model-hero-caption"><span>'+(!state.previewChoice&&!item.hasPreview&&item.remotePreview&&item.remotePreviewSource==='civarchive'?esc(ct('CivArchive · archived listing example','CivArchive · 보관된 페이지 예제')):text(state.previewChoice||item.remoteOnly||!item.hasPreview&&item.remotePreview?'civitaiExample':'localPreview'))+'</span>'+(state.previewChoice?button(tr('restorePreview'),'reset-preview','','small-button'):'')+'</div>'+exampleStrip(item):pendingVisual;
    const tabs=remote?[['overview','overview'],['metadata','metadataTab']]:[['overview','overview'],['metadata','metadataTab'],['sources','sources'],['file','fileTab']];
    const tab=tabs.some(([id])=>id===state.detailTab)?state.detailTab:'overview';
    const content=item?missingRecordNotice(item)+'<div class="model-detail-tabs" role="tablist">'+tabs.map(([id,key])=>'<button type="button" role="tab" id="model-detail-tab-'+id+'" aria-controls="model-detail-panel" tabindex="'+(tab===id?0:-1)+'" data-m-action="detail-tab" data-value="'+id+'" aria-selected="'+(tab===id)+'">'+ (id==='sources'?ct('Sources','출처'):text(key))+'</button>').join('')+'</div><div class="model-detail-tab-content" role="tabpanel" id="model-detail-panel" aria-labelledby="model-detail-tab-'+tab+'">'+(tab==='sources'?provenance.render(item):tab==='file'?fileDetails(item):tab==='metadata'?metadataDetails(item):overview(item))+'</div>':state.detailError?button(tr('retry'),'retry-detail'):'';
    return renderAssetDetail({type:'model',id:state.selected,title:item?modelTitle(item):tr('detailTitle'),subtitle:item?[item.kind,familyLabel(item),item.metadataSummary?.version].filter(Boolean).join(' · '):'',visual,content,related:relatedContent(item),actions:(canSendLora(item)?button(ct('Send to ComfyUI','ComfyUI로 보내기'),'send-lora','','primary',state.detailLoading):item?.remoteOnly?button(ct('Download model','모델 다운로드'),'download-model','','primary',state.detailLoading):item&&itemWarning(item)?'<span class="status-pill warning">'+esc(itemStatus(item))+'</span>':'')+(item&&!item.remoteOnly&&item.availability==='available'?button(ct('Move…','이동…'),'move-asset','','',state.detailLoading)+button(ct('Delete…','삭제…'),'delete-asset','','asset-delete-danger',state.detailLoading):''),loading:state.detailLoading,error:state.detailError?serverMessage(state.detailError):''});
  }
  function sourceCard(source) {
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
  function openSyncStatus(){if(!root)return;state.manageOpen=true;state.sourceActionError='';refresh();root.querySelector('[data-m-sync-heading]')?.focus();}
  function folderSyncSettings() {
    return `<section class="model-sync-settings" aria-label="${text('folderCivitaiSync')}"><div><h3 tabindex="-1" data-m-sync-heading>${text('folderCivitaiSync')}</h3><p class="muted small">${text('folderSyncHelp')}</p></div><div class="toolbar">${button(tr('syncVisiblePage'), 'sync-page', '', 'subtle small-button', !!state.syncJob || !state.items.length)}${failureButton()}</div></section>`;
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
  function renderBrowser() {
    const failed = state.sources.filter(s => s.status === 'error');
    const top = `<div class="assets-top-actions asset-library-actions"><span class="model-live-label asset-library-label">${icon('folder')}${text('localLibrary', { count: state.sources.length })}</span><div class="toolbar"><a class="button" href="#activity/all?domain=assets&amp;scope=model-files">${ct('Activity history','활동 기록')}</a>${button(ct('Recovery','복구함'),'file-recovery')}${button(tr('folderCivitaiSync'), 'manage-civitai', '', '', !state.sources.length)}${button(icon('folder') + text('manageFolders'), 'manage')}${button(icon('rotate-ccw') + text('refresh'), 'refresh', '', 'subtle', state.sourceLoading)}</div></div>`;
    if (!state.sourcesLoaded && !state.items.length) return `<div class="model-browser-view" ${state.selected?'hidden inert':''}>${top}<div class="empty-state" role="status">${icon('rotate-ccw')}<h2>${text('checkingFolders')}</h2></div></div>`;
    if (!state.sources.length && !state.items.length) return `<div class="model-browser-view" ${state.selected?'hidden inert':''}>${top}${alert(state.sourceError)}<section class="model-onboarding"><div class="model-onboarding-icon">${icon('folder')}</div><span class="eyebrow">AWIW / MODELS</span><h2>${text('onboardingTitle')}</h2><p>${text('onboardingHint')}</p>${button(icon('plus') + text('registerFolder'), 'manage', '', 'primary')}<p class="small muted">${text('originalsSafe')}</p></section></div>`;
    const source = state.sources.find(s => s.id === state.sourceId);
    const stale = failed.length ? `<div class="model-notice error" role="status"><strong>${text('scanFailed', { names: failed.map(s => s.name || s.path).join(', ') })}</strong><p>${text('scanFailedHint')}</p>${button(tr('folderStatus'), 'manage', '', 'small-button')}</div>` : '';
    const scanningNote = renderAssetProgress(state.sources, {
      actions: button(tr('folderStatus'), 'manage', '', 'small-button') + failureButton(),
      localDismissed: localSummary.isDismissed(state.sources),
      dismissLocalAction: button(tr('closeSyncSummary'), 'dismiss-local-summary', '', 'small-button subtle', false, tr('closeLocalSummaryLabel')),
      remoteDismissed: syncSummary.isDismissed(state.sources),
      dismissRemoteAction: button(tr('closeSyncSummary'), 'dismiss-civitai-summary', '', 'small-button subtle', false, tr('closeSyncSummaryLabel')),
    });
    const filters = `<div class="asset-filter-row asset-library-filters"><label>${text('status')}<select data-m-filter="status">${option('all', tr('allStatuses'), state.status)}${state.facets.statuses.filter(s => s.id !== 'all').map(s => option(s.id, `${tr(s.id)} (${s.count})`, state.status)).join('')}</select></label><label>${text('civitaiMetadata')}<select data-m-filter="metadata">${option('all', tr('allMetadata'), state.metadata)}${option('synced', tr('withMetadata'), state.metadata)}${option('missing', tr('withoutMetadata'), state.metadata)}</select></label><label>${text('sort')}<select data-m-filter="sort">${option('recent', tr('recent'), state.sort)}${option('name', tr('nameSort'), state.sort)}</select></label></div>`;
    const scope = source ? source.name || source.path : state.group !== 'all' ? groupLabel(state.group) : tr('allRegistered');
    return `<div class="model-browser-view" ${state.selected?'hidden inert':''}>${top}<div class="model-source-status">${alert(state.sourceError)}${stale}${scanningNote}</div><div class="asset-browser" ${state.selected?'hidden inert':''}><aside class="scope-rail">${scopeRail()}</aside><section class="asset-results" aria-label="${text('modelsList')}" aria-busy="${state.listLoading}"><div class="library-tools asset-library-toolbar"><label class="search-field">${icon('search')}<input type="search" data-m-field="query" aria-label="${text('search')}" value="${esc(state.query)}" placeholder="${text('searchPlaceholder')}" autocomplete="off"></label>${button(ct(state.selectionMode?'Done':'Select',state.selectionMode?'완료':'선택'),'selection-mode','','',false)}${renderAssetViewSwitch({ options: [['small','grid-2x2','smallView'],['large','image','largeView'],['list','list','listView']].map(([value, glyph, label]) => ({ value, glyph, label: tr(label) })), value: state.view, dataAttribute: 'data-m-view', label: ct('View options', '보기 방식'), icon, escapeHtml: esc, className: 'view-switch model-view-switch' })}</div>${filters}${selectionBar()}<div class="results-meta"><span>${state.listLoading && !state.items.length ? text('loading') : text('modelCount', { count: state.total.toLocaleString(locale()) })}</span><span>${esc(scope)}${state.base !== 'all' ? ' / ' + esc(state.base) : ''}</span></div><div class="model-list-error">${state.items.length ? alert(state.listError) : ''}</div><div class="asset-library-scroll" tabindex="0" role="region" aria-label="${text('modelsList')}"><div class="asset-grid model-view-${state.view} ${state.view === 'list' ? 'list-view' : ''}">${cards()}</div><div class="model-pagination"><span role="status" aria-live="polite">${text('loadedModels', { count: state.items.length.toLocaleString(locale()), total: state.total.toLocaleString(locale()) })}</span><div class="toolbar">${state.items.length && state.listError ? button(tr('retry'), 'retry-list', '', 'subtle', state.listLoading) : state.items.length < state.total ? button(tr(state.listLoading ? 'loading' : 'loadMore'), 'load-more', '', 'subtle', state.listLoading) : ''}</div></div></div></section></div></div>`;
  }

  function render(){return '<div class="real-models">'+renderBrowser()+(state.selected?detailContent():'')+dialogs()+'</div>';}

  function refresh() {
    if (!root || !root.isConnected) return;
    const focused = document.activeElement;
    const field = focused && root.contains(focused) ? focused.getAttribute('data-m-field') : null;
    const selectedFolder = focused && root.contains(focused) ? focused.getAttribute('data-m-folder') : null;
    const syncSource = focused && root.contains(focused) ? focused.getAttribute('data-m-sync-source') : null;
    const watchSource = focused && root.contains(focused) ? focused.getAttribute('data-m-watch-source') : null;
    const registrationSync = focused && root.contains(focused) && focused.hasAttribute('data-m-auto-sync');
    const sourceAction = focused && root.contains(focused) && focused.closest('.model-source-card') ? { action: focused.getAttribute('data-m-action'), value: focused.getAttribute('data-value') } : null;
    const recordAction = focused && root.contains(focused) && focused.closest('.model-missing-record') ? { action: focused.getAttribute('data-m-action'), value: focused.getAttribute('data-value') } : null;
    let selection;
    if (field) { try { selection = [focused.selectionStart, focused.selectionEnd]; } catch {} }
    const scrollSelector = '.model-source-dialog,.model-folder-layout,.model-folder-registry,.model-folder-add,.model-failures-dialog,.model-directory-list,.scope-rail,.asset-library-scroll,.asset-detail-content,.asset-detail-related';
    const scrolls = [...root.querySelectorAll(scrollSelector)].map(node => [node.className, node.scrollTop]);
    const current = root.querySelector('.real-models');
    const sameDetail=root.querySelector('[data-asset-detail]')?.dataset.assetId===state.selected;
    const exampleScroll=sameDetail?root.querySelector('[data-m-example-strip]')?.scrollLeft:undefined;
    const exampleFocus=sameDetail&&focused&&root.contains(focused)&&focused.closest?.('.model-example-section')?{action:focused.getAttribute('data-m-action'),value:focused.getAttribute('data-value'),strip:focused.hasAttribute('data-m-example-strip')}:null;
    const relatedOpen=sameDetail?root.querySelector('.asset-detail-related')?.open:undefined;
    const expanded = sameDetail?[...root.querySelectorAll('.model-metadata-item[open]')].map(node => node.querySelector('summary')?.textContent):[];
    const failureDetails = [...root.querySelectorAll('[data-m-failure-detail][open]')].map(node => node.dataset.mFailureDetail);
    refreshing = true;
    if (!current) root.innerHTML = render();
    else {
      const template = document.createElement('template'); template.innerHTML = render();
      const next = template.content.querySelector('.real-models');
      for(const selector of ['.model-browser-view','[data-asset-detail]']){
        const oldNode=current.querySelector(selector),newNode=next.querySelector(selector);
        if(oldNode&&newNode){
          if(selector==='.model-browser-view'){
            oldNode.hidden=!!state.selected;oldNode.inert=!!state.selected;
            const oldBrowser=oldNode.querySelector('.asset-browser');if(oldBrowser){oldBrowser.hidden=!!state.selected;oldBrowser.inert=!!state.selected;}
          }
          if(!composingQuery&&oldNode.outerHTML!==newNode.outerHTML){
            if(selector==='.model-browser-view'&&oldNode.querySelector('.asset-browser')&&newNode.querySelector('.asset-browser')){
              for(const part of ['.assets-top-actions','.model-source-status','.scope-rail','.library-tools','.model-selection-bar','.asset-filter-row','.results-meta','.model-list-error','.model-pagination']){
                const before=oldNode.querySelector(part),after=newNode.querySelector(part);
                if(before&&after&&before.outerHTML!==after.outerHTML){
                  const input=before.querySelector('[data-m-field="query"]'),replacement=after.querySelector('[data-m-field="query"]');if(input&&replacement)replacement.replaceWith(input);
                  before.replaceWith(after);
                }
              }
              const grid=oldNode.querySelector('.asset-grid'),nextGrid=newNode.querySelector('.asset-grid');
              if(grid&&nextGrid&&grid.outerHTML!==nextGrid.outerHTML)patchAssetCards(grid,nextGrid,'data-model-card');
              oldNode.querySelector('.asset-results')?.setAttribute('aria-busy',String(state.listLoading));
              continue;
            }
            if (selector === '[data-asset-detail]' && sameDetail && patchAssetMedia(oldNode, newNode)) continue;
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
    for (const [name, top] of scrolls) {
      const element = [...root.querySelectorAll(scrollSelector)].find(node => node.className === name);
      if (element) element.scrollTop = top;
    }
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
    refreshing = false;motion.sync();videos.sync();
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
      const data = await api('/api/model-sources'+(getLibraryScope()==='models'?'?scope=models':'')); if (!active(token) || sequence !== sourceSequence) return;
      if (!Array.isArray(data.items)) throw new Error(tr('invalidSources'));
      state.sources = data.items; state.sourcesLoaded = true; state.sourceError = '';
      syncSummary.observe(state.sources);
      localSummary.observe(state.sources);
      if (state.sourceId !== 'all' && !state.sources.some(s => s.id === state.sourceId)) state.sourceId = 'all';
      if (!state.sources.length) state.hashPending.clear();
    } catch (error) {
      if (active(token) && sequence === sourceSequence && !isAbort(error)) { state.sourcesLoaded = true; state.sourceError = error.message; }
    } finally { if (active(token) && sequence === sourceSequence) state.sourceLoading = false; }
  }
  function modelQuery() {
    return new URLSearchParams({ q: state.query, group: state.group, sourceId: state.sourceId, status: state.status, metadata: state.metadata, family: state.base, sort: state.sort, scope: getLibraryScope() === 'models' ? 'models' : 'all' });
  }
  function resetModelRange() {
    state.selectedIds.clear();
    const scroller=root?.querySelector('.asset-library-scroll');if(scroller)scroller.scrollTop=0;
    ++listSequence; listRequest?.controller.abort(); listRequest = null; appendRequest = null;
    state.rangeLimit = state.limit; state.items = []; state.total = 0;
    state.listError = ''; state.listLoading = false; state.listRetry = 'refresh';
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
    const request = { key, controller, append, promise: null }; listRequest = request;
    state.listLoading = true; state.listRetry = append ? 'append' : 'refresh';
    if (!quiet) refresh();
    request.promise = (async () => {
      try {
        let offset = 0, total = 0, facets = null;
        const items = new Map();
        // Re-read the visible prefix when extending it: metadata filters can
        // gain or lose members during sync, making a bare next offset unsafe.
        do {
          const limit = Math.min(120, target - offset);
          const page = new URLSearchParams(params); page.set('offset', String(offset)); page.set('limit', String(limit));
          const data = await api(`/api/models?${page}`, { signal: controller.signal });
          if (!active(token) || sequence !== listSequence || key !== modelQuery().toString()) return;
          if (!Array.isArray(data.items)) throw new Error(tr('invalidModels'));
          total = Number(data.total) || 0; facets = data.facets;
          for (const item of data.items) items.set(item.id, item);
          offset += data.items.length;
          if (!data.items.length) break;
        } while (offset < target && offset < total);
        if (!active(token) || sequence !== listSequence) return;
        // Commit together, keeping existing cards and scroll intact on failure.
        state.items = [...items.values()]; state.total = total; state.rangeLimit = target;
        state.facets = { total: Number.isInteger(facets?.total) ? facets.total : null, groups: facets?.groups || [], bases: facets?.bases || [], statuses: facets?.statuses || [], familyGroups: facets?.familyGroups || [] };
        state.listError = '';
        for (const item of state.items) if (['ready', 'error'].includes(item.hashStatus)) state.hashPending.delete(item.id);
      } catch (error) {
        if (active(token) && sequence === listSequence && !isAbort(error)) state.listError = error.message;
      } finally {
        if (listRequest === request) listRequest = null;
        if (active(token) && sequence === listSequence) { state.listLoading = false; refresh(); }
      }
    })();
    return request.promise;
  }
  async function loadMoreModels() {
    if (appendRequest || listRequest?.append || state.items.length >= state.total) return;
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
      else data=detailData(await api('/api/models/'+idPath(id)));
      if (!active(token) || sequence !== detailSequence || state.selected !== id) return;
      if (!data?.id||data.id!==id) throw new Error(tr('invalidDetail'));
      state.detail = data; state.detailError = '';state.openingPreview=null;
      if (['ready', 'error'].includes(data.hashStatus)) state.hashPending.delete(id);
    } catch (error) { if (active(token) && sequence === detailSequence && state.selected === id && !isAbort(error)) { state.detailError = error.message; state.hashPending.delete(id); } }
    finally { if (active(token) && sequence === detailSequence&&state.selected===id) { state.detailLoading = false; refresh(); schedulePoll(); } }
  }
  function scheduleRelated(){
    clearTimeout(relatedTimer);relatedTimer=null;
    if(!root||!state.selected||state.selected.startsWith('civitai:')||state.relatedError||!(Number(state.related?.relationIndex?.pending)>0))return;
    const id=state.selected,token=epoch;
    relatedTimer=setTimeout(()=>{relatedTimer=null;if(active(token)&&state.selected===id)return loadRelated(id,{quiet:true});},2000);
  }
  function loadRelated(id,{quiet=false}={}){
    if(id.startsWith('civitai:'))return Promise.resolve();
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
  function needsEnrichmentPolling() { return !!state.selected && state.detailTab === 'file' && !!state.detail?.hash && !state.detail?.remoteOnly && Number(state.detail?.hashProfileVersion || 0) < 2 && ['pending', 'running'].includes(state.detail?.hashEnrichment?.status); }
  function needsPolling() { return needsMainPolling() || needsEnrichmentPolling(); }
  function schedulePoll() {
    clearTimeout(pollTimer); pollTimer = null;
    if (!root || polling || !needsPolling()) return;
    pollTimer = setTimeout(async () => {
      if (!root) return; polling = true; const token = epoch, selected = state.selected;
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
  async function sourceAction(action, id = '') {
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
          if (state.sourceId === id) state.sourceId = 'all';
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
    if (state.sourceBusy || !id) return;
    const token = epoch; state.sourceBusy = true; state.sourceActionError = ''; refresh();
    try { await api('/api/model-actions/watch', { method: 'PUT', body: { sourceId: id, enabled } }); }
    catch (error) { if (active(token) && !isAbort(error)) state.sourceActionError = error.message; }
    finally { if (active(token)) { state.sourceBusy = false; await reload(); } }
  }
  async function removeMissingRecord(id) {
    if (state.recordBusy || state.removeRecord !== id || state.selected !== id || state.detailLoading || state.detail?.id !== id || state.detail.remoteOnly || state.detail.availability !== 'missing') return;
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
    if (state.hashPending.has(id)) return;
    state.hashPending.add(id); state.detailError = ''; refresh(); const token = epoch;
    try {
      await api(`/api/models/${idPath(id)}/hash`, { method: 'POST', body: {} });
      if (active(token)) { if (state.selected === id) await loadDetail(id, { quiet: true }); schedulePoll(); }
    } catch (error) { if (active(token) && !isAbort(error)) { state.hashPending.delete(id); state.detailError = error.message; refresh(); } }
  }
  async function startSync(ids) {
    try {const job=await api('/api/civitai/sync',{method:'POST',body:{ids}});state.syncJob=job.id;state.detailError='';refresh();schedulePoll();}
    catch(error){if(!isAbort(error)){state.detailError=error.message;toast(error.message);refresh();}}
  }
  function captureListPosition(){
    const ancestors=[];for(let node=root?.parentElement;node;node=node.parentElement)if(node.scrollTop||node.scrollLeft)ancestors.push({node,top:node.scrollTop,left:node.scrollLeft});
    const panes=['.scope-rail','.asset-library-scroll'].map(selector=>({selector,top:root?.querySelector(selector)?.scrollTop||0}));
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
    modelDownloads.close();
    ++closeSequence;++detailSequence;++relatedSequence;
    clearTimeout(relatedTimer);relatedTimer=null;
    videos.pauseAll();
    if(!state.selected&&root&&!(options.restoring&&listPosition))listPosition=captureListPosition();
    const origin=motion.capture(options.origin||null);
    state.openingPreview=origin?.src?{src:origin.src,width:Math.max(1,Math.round(origin.rect?.width||1)),height:Math.max(1,Math.round(origin.rect?.height||1))}:null;
    state.previewOpen=false;state.previewChoice=null;state.selected=id;
    state.detail=options.item||state.items.find(item=>item.id===id)||null;
    state.detailError='';state.detailLoading=true;state.detailTab='overview';state.removeRecord='';state.recordError='';
    state.related=null;state.relatedLoading=!id.startsWith('civitai:');state.relatedError='';
    pendingEnter=!root;
    if(options.history!==false)onDetailChange({type:'model',id},options);
    if(!root)return Promise.resolve();
    refresh();const rect=root.getBoundingClientRect?.();if(rect?.top<0)window.scrollTo?.({left:0,top:(window.scrollY||0)+rect.top-16,behavior:'instant'});
    motion.enter();return Promise.all([loadDetail(id),loadRelated(id)]);
  }
  async function closeDetail(options={}){
    if(!state.selected)return;
    modelDownloads.close();
    videos.pauseAll();
    const closing=++closeSequence,id=state.selected;++detailSequence;++relatedSequence;
    clearTimeout(relatedTimer);relatedTimer=null;
    const clear=()=>{if(closeSequence!==closing||state.selected!==id)return;state.previewOpen=false;state.previewChoice=null;state.openingPreview=null;state.selected='';state.detail=null;state.detailError='';state.detailLoading=false;state.related=null;state.relatedLoading=false;state.relatedError='';refresh();schedulePoll();restoreListPosition();};
    if(root)await motion.leave(clear);else clear();
    if(closeSequence===closing&&!state.selected&&options.history!==false)onDetailChange(null,options);
  }
  function changeFilter(key, value) { state[key] = value; clearTimeout(queryTimer); queryTimer = null; resetModelRange(); loadModels(); }
  async function copy(value) { try { await navigator.clipboard.writeText(String(value)); toast(tr('copied')); } catch { toast(tr('copyFailed')); } }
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
    provenance.mount(root,signal);
    bindAssetMoveDrag(root,{signal,cardSelector:'[data-model-card]',idAttribute:'data-model-card',getItems:()=>state.items,getSelection:()=>state.selectedIds,kind:'model',openMove:(items,destination)=>assetMove.open(items,destination)});
    window.addEventListener?.('awiw:gallery-prepared',()=>{if(state.selected&&!state.selected.startsWith('civitai:'))loadRelated(state.selected,{quiet:true});},{signal});
    window.addEventListener?.('resize',updateExampleNavigation,{signal});
    root.addEventListener('scroll',event=>{if(event.target.hasAttribute?.('data-m-example-strip'))updateExampleNavigation();},{signal,capture:true});

    root.addEventListener('input', event => {
      const field = event.target.dataset.mField; if (!field) return;
      if (state.sourceBusy && ['folderPath', 'browseInput'].includes(field)) return;
      if (['query', 'folderPath', 'browseInput'].includes(field)) state[field] = event.target.value;
      if (field === 'query') { resetModelRange(); clearTimeout(queryTimer); queryTimer = null; if (!composingQuery && !event.isComposing) queryTimer = setTimeout(() => { queryTimer = null; loadModels(); }, 300); }
    }, { signal });
    root.addEventListener('compositionstart', event => { if (event.target.dataset.mField === 'query') { composingQuery = true; clearTimeout(queryTimer); queryTimer = null; } }, { signal });
    root.addEventListener('compositionend', event => { if (event.target.dataset.mField === 'query') { composingQuery = false; state.query = event.target.value; resetModelRange(); clearTimeout(queryTimer); queryTimer = setTimeout(() => { queryTimer = null; loadModels(); }, 300); } }, { signal });
    root.addEventListener('change', event => {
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
      if (d.mSelect) { if(state.selectionMode)toggleSelected(d.mSelect);else selectModel(d.mSelect,{origin:target.closest('.model-library-card')?.querySelector('.asset-cover')||target}); return; }
      if (d.mBrowse !== undefined) { browse(d.mBrowse); return; }
      if (d.mGroup) { state.base = 'all'; changeFilter('group', d.mGroup); return; }
      if (d.mBase !== undefined) { state.group = d.mBaseGroup; changeFilter('base', d.mBase); return; }
      if (d.mSource) { changeFilter('sourceId', d.mSource); return; }
      if (d.mScope) { state.scope = d.mScope; state.group = 'all'; state.sourceId = 'all'; state.base = 'all'; resetModelRange(); clearTimeout(queryTimer); queryTimer = null; loadModels(); return; }
      if (d.mView) { state.view = d.mView; refresh(); return; }
      switch (d.mAction) {
        case 'selection-mode': state.selectionMode=!state.selectionMode;if(!state.selectionMode)state.selectedIds.clear();refresh();break;
        case 'select-loaded': for(const item of state.items)if(state.selectedIds.size<500)state.selectedIds.add(item.id);refresh();break;
        case 'clear-selection': state.selectedIds.clear();refresh();break;
        case 'batch-delete': if(selectionAvailable())assetDelete.open(selectedAssets());break;
        case 'batch-move': if(selectionAvailable())assetMove.open(selectedAssets());break;
        case 'move-asset': if(state.detail&&!state.detail.remoteOnly&&state.detail.availability==='available')assetMove.open({...state.detail,kind:'model'});break;
        case 'send-lora': if(!state.detailLoading&&canSendLora(state.detail))openLora({modelId:state.detail.id,name:modelTitle(state.detail),file:state.detail.file}); break;
        case 'download-model': if(state.detail?.remoteOnly&&!state.detailLoading)modelDownloads.open(state.detail.civitai.version); break;
        case 'toggle-group': state.collapsedGroups.has(d.value) ? state.collapsedGroups.delete(d.value) : state.collapsedGroups.add(d.value); refresh(); break;
        case 'detail-tab': state.detailTab = d.value;if(d.value==='sources')void provenance.load(state.detail);refresh(); schedulePoll(); break;
        case 'request-remove-record': if (!state.recordBusy && !state.detailLoading && state.selected === d.value && state.detail?.id === d.value && !state.detail.remoteOnly && state.detail.availability === 'missing') { state.removeRecord = d.value; state.recordError = ''; refresh(); root.querySelector('[data-m-action="cancel-remove-record"]')?.focus(); } break;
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
        case 'manage': state.manageOpen = true; state.sourceActionError = ''; refresh(); root.querySelector(state.sources.length ? '[data-m-registered-heading]' : '[data-m-field="folderPath"]')?.focus(); break;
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
        case 'request-remove': state.expandedSources.add(d.value); state.removeSource = d.value; refresh(); break;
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
        case 'reset-filters': Object.assign(state, { query: '', group: 'all', sourceId: 'all', status: 'all', metadata: 'all', base: 'all' }); clearTimeout(queryTimer); queryTimer = null; resetModelRange(); loadModels(); break;
        case 'load-more': loadMoreModels(); break;
        case 'retry-list': if (!state.listLoading) loadModels({ append: state.listRetry === 'append' }); break;
        case 'delete-asset': if(state.detail&&!state.detail.remoteOnly&&state.detail.availability==='available')assetDelete.open({...state.detail,kind:'model'}); break;
        case 'file-actions': if(state.detail&&!state.detail.remoteOnly)fileActions.open(state.detail,state.sources); break;
        case 'file-recovery': fileActions.recovery(); break;
        case 'watch-folders': state.manageOpen = true; refresh(); break;
        case 'hash': startHash(d.value); break;
        case 'sync': startSync([d.value]); break;
        case 'sync-page': startSync(state.items.filter(m=>m.availability==='available').map(m=>m.id)); break;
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
    const restoreMountedList=()=>{if(active(mountedEpoch)&&!state.selected&&!interrupted&&listPosition===savedPosition)restoreListPosition();};
    // Route rendering resets the window after mount. Restore in the next
    // microtask and once data settles, unless the user has started interacting.
    queueMicrotask(restoreMountedList);
    reload().then(restoreMountedList).finally(()=>{for(const name of ['wheel','touchstart','pointerdown','keydown'])window.removeEventListener?.(name,interruptRestore);});
  }
  function unmount() {
    if(root&&!state.selected)listPosition=captureListPosition();
    videos.dispose();
    modelDownloads.close();
    assetDelete.close();assetMove.close();provenance.dispose();fileActions.close();if(!pendingEnter)motion.dispose();
    if(!pendingEnter){state.selected='';state.detail=null;state.detailError='';state.related=null;state.relatedError='';state.previewChoice=null;state.openingPreview=null;++detailSequence;++relatedSequence;}
    ++epoch; events?.abort(); events = null;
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
  return { render, mount, unmount, open, openRemote, closeDetail, openSyncFailures:openFailures, openSyncStatus, hasDetail:()=>!!state.selected,
    async refreshLibraryScope() { resetModelRange(); if(root) { await loadSources({quiet:true}); if(root) await loadModels(); } } };

}
