import { getLocale } from './i18n.js';
import { renderAssetViewSwitch } from './asset-library-controls.js';
import { createCreatorFeedPicker, renderCivitaiCreatorActions } from './civitai-creator-actions.js';
import { createWorkbenchRegionPanel } from './workbench-region-panel.js';
export function createCivitaiCurate({ icon = () => '', escapeHtml, toast = () => {}, navigate = () => {}, openPrompt = () => {}, openSearch = () => navigate('civitai', 'search'), openModel = () => {}, openContentRatings = () => {} } = {}) {
  const esc = escapeHtml || (value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
  const tr = (en, ko) => getLocale() === 'ko' ? ko : en;
  const region = createWorkbenchRegionPanel({ prefix: 'civitai', storagePrefix: 'awiw.civitai-region', key: 'curate', label: () => tr('Library & filters', '라이브러리와 필터'), defaultWidth: 250, min: 240, max: 440, maxRatio: .45, collapsible: false });
  const blank = () => ({ name: '', rules: { creators: [], resources: [], baseModels: [], includeTerms: [], excludeTerms: [], sort: 'Most Reactions', period: 'Week' } });
  const filterPreferenceKey = 'awiw.curate.filters-visible';
  let filterPreference = null;
  try { const saved = globalThis.localStorage?.getItem(filterPreferenceKey); if (saved === 'open' || saved === 'closed') filterPreference = saved === 'open'; } catch {}
  const state = { feeds: [], feed: blank(), catalog: { baseModels: [], sorts: ['Most Reactions', 'Most Comments', 'Most Collected', 'Newest', 'Oldest', 'Random'], periods: ['AllTime', 'Year', 'Month', 'Week', 'Day'] }, resources: [], creators: [], creatorQuery: '', resourceQuery: '', images: [], image: null, relations: [], relationBusy: false, relationError: '', cursor: null, result: null, applied: null, busy: false, error: '', dirty: false, loaded: false, editor: false,fullDetail:false };
  const creatorPicker = createCreatorFeedPicker({ toast, onSaved(feed) {
    state.feeds = state.feeds.some(item => item.id === feed.id) ? state.feeds.map(item => item.id === feed.id ? feed : item) : [...state.feeds, feed];
    snapshots.delete(`feed:${feed.id}`);
    if (state.feed.id === feed.id && !state.dirty) { state.feed = structuredClone(feed); if (state.mode === 'feed') state.cursor = null; }
    // A dirty editor keeps its original revision. The normal save conflict guard
    // prevents it from overwriting a creator added to the saved feed.
    paint();
    host?.querySelector('[data-curate="creator-feed"]')?.focus?.({ preventScroll: true });
    if (state.mode === 'feed' && state.feed.id === feed.id && !state.dirty) void task(() => loadPage(false, false, true));
  } });
  let contentRatings = { configured: false, mask: 0, revision: 0 }, ratingsReload = false;
  const relations = new Map();
  state.view = 'large';
  try { if (globalThis.localStorage?.getItem('awiw.curate.view') === 'small') state.view = 'small'; } catch {}
  const snapshots = new Map();
  Object.assign(state, { mode: 'featured', draftCreated: false, collectionOrderDraft: null, collectionOrderBase: null, collectionOrderError: '', collections: [], collection: null, collectionsError: '', collectionsAuth: false, libraryOpen: false, libraryLoading: false, libraryError: '', collectionDialog: false, collectionIdentity: '', collectionQuery: '', collectionSort: 'Most Followers', collectionResults: [], collectionCursor: null, collectionSearched: false, collectionBusy: false, collectionError: '', collectionAuth: false, errorAuth: false });
  let dialogEpoch = 0, activeQuery = null, featuredSync = null;
  state.featuredSyncError = '';
  state.featuredPages = [];
  state.queryProgress = null; state.queryInterrupted = false;
  let headerNew;
  let homeImageEntry = null;
  let host, controller, requests, epoch = 0, detailEpoch = 0, feedScroll = 0, returnImage = 0;
  const sidebarScroll = { library: 0, rules: 0 };
  const api = async (path, body, method = body ? 'POST' : 'GET', signal = requests?.signal) => { const generation = epoch; const response = await fetch('/api/civitai/curate/' + path, { method, signal, headers: body ? { 'Content-Type': 'application/json', 'X-AWIW-Request': '1' } : {}, ...(body ? { body: JSON.stringify(body) } : {}) }); const data = await response.json(); if (generation !== epoch) { if (path === 'query' && data.jobId) cancelRemoteQuery(data.jobId); throw new DOMException('Navigation changed.', 'AbortError'); } if (!response.ok) { const error = new Error(data.error?.message || 'The feed request failed.'); error.statusCode = response.status; throw error; } return data; };
  const needsKey = error => [401, 403].includes(Number(error?.statusCode || error?.errorStatus));
  const viewKey = () => state.mode === 'featured' ? 'featured' : state.mode === 'collection' ? `collection:${state.collection?.id}` : `feed:${state.feed.id || 'draft'}`;
  function persistSelection() {
    try {
      globalThis.localStorage?.setItem('awiw.curate.selection', state.mode === 'collection' ? `collection:${state.collection.id}` : state.mode === 'feed' ? `feed:${state.feed.id || 'draft'}` : 'featured');
      globalThis.localStorage?.setItem('awiw.curate.collection-selection', state.mode === 'collection' ? String(state.collection.id) : '');
    } catch {}
  }
  function rememberView() {
    const scroll = state.image ? feedScroll : host?.querySelector('[data-curate-scroll="feed"]')?.scrollTop || feedScroll;
    while (snapshots.size >= 24) snapshots.delete(snapshots.keys().next().value);
    snapshots.set(viewKey(), { images: state.images, result: state.result, cursor: state.cursor, applied: state.applied, scroll, featuredPages: state.mode === 'featured' ? state.featuredPages : [], incomplete: Boolean(activeQuery) || state.queryInterrupted });
  }
  function clearView() { state.queryInterrupted = false; state.featuredSyncError = ''; state.featuredPages = []; detailEpoch++; state.image = null; state.fullDetail = false; state.imageBusy = false; state.imageError = ''; state.original = false; state.relations = []; state.images = []; state.result = null; state.cursor = null; state.applied = null; state.error = ''; state.errorAuth = false; feedScroll = 0; }
  function restoreView() {
    const saved = snapshots.get(viewKey()); if (!saved) return false;
    if (state.mode === 'feed' && !state.dirty && state.feed.id && saved.applied?.revision !== state.feed.revision) { snapshots.delete(viewKey()); return false; }
    Object.assign(state, { images: saved.images, result: saved.result, cursor: saved.cursor, applied: saved.applied, featuredPages: saved.featuredPages || [], queryInterrupted: Boolean(saved.incomplete) }); feedScroll = saved.scroll;
    return Boolean(saved.result && !saved.result.partial && !saved.incomplete);
  }
  function resetRequests() { cancelQuery(); stopFeaturedSync(); epoch++; requests?.abort(); requests = new AbortController(); state.busy = false; state.libraryLoading = false; }
  const queryEditActions = new Set(['load', 'restore', 'editor', 'remove-creator', 'add-creator', 'remove-resource', 'remove-base', 'add-model', 'add-version', 'find-filter']);
  const actionBusy = action => state.busy && !(activeQuery && queryEditActions.has(action));
  const canRestore = () => Boolean(state.feed.id && (state.dirty || state.applied?.request?.rules));
  function draftNotice() { return state.dirty ? tr('Changes are not saved.', '아직 저장하지 않은 변경사항입니다.') : ''; }
  const button = (label, action, value = '', disabled = false, primary = false) => `<button type="button" class="button ${primary ? 'primary' : ''}" data-curate="${action}" data-value="${esc(value)}" data-curate-busy-control="${Boolean(disabled)}" ${actionBusy(action) || disabled ? 'disabled' : ''}>${label}</button>`;
  const iconButton = (label, action, glyph, value = '', disabled = false) => `<button type="button" class="button curate-icon-button" data-curate="${action}" data-value="${esc(value)}" data-curate-busy-control="${Boolean(disabled)}" aria-label="${esc(label)}" title="${esc(label)}" ${actionBusy(action) || disabled ? 'disabled' : ''}>${icon(glyph) || `<img src="/public/icons/${glyph}.svg" alt="" aria-hidden="true">`}</button>`;
  const input = (label, key, value, multiline = false, placeholder = '') => `<label class="field"><span>${esc(label)}</span>${multiline ? `<textarea rows="3" data-curate-field="${key}" placeholder="${esc(placeholder)}">${esc(value)}</textarea>` : `<input data-curate-field="${key}" value="${esc(value)}" placeholder="${esc(placeholder)}">`}</label>`;
  const split = value => value.split(/[,\n]+/).map(item => item.trim()).filter(Boolean);
  const resourceLabel = resource => resource.kind === 'version' ? `${resource.name || 'Model'} · ${resource.versionName || resource.modelVersionId}` : resource.name || `Model ${resource.modelId}`;
  const filterCount = () => ['creators', 'resources', 'baseModels', 'includeTerms', 'excludeTerms'].reduce((count, key) => count + state.feed.rules[key].length, 0);
  function setFiltersVisible(visible) {
    state.editor = visible; filterPreference = visible;
    if (!visible) host?.querySelector('.curate-filters-dialog')?.close?.();
    try { globalThis.localStorage?.setItem(filterPreferenceKey, visible ? 'open' : 'closed'); } catch {}
  }
  function filterSummary() {
    const rules = state.feed.rules, groups = [];
    if (rules.creators.length) groups.push(tr(`Creators ${rules.creators.length}`, `제작자 ${rules.creators.length}명`));
    if (rules.resources.length) groups.push(tr(`Models ${rules.resources.length}`, `모델 ${rules.resources.length}개`));
    if (rules.baseModels.length) groups.push(rules.baseModels.length === 1 ? rules.baseModels[0] : tr(`Base models ${rules.baseModels.length}`, `기반 모델 ${rules.baseModels.length}개`));
    if (rules.includeTerms.length) groups.push(tr(`Required terms ${rules.includeTerms.length}`, `포함 단어 ${rules.includeTerms.length}개`));
    if (rules.excludeTerms.length) groups.push(tr(`Excluded terms ${rules.excludeTerms.length}`, `제외 단어 ${rules.excludeTerms.length}개`));
    const pending = state.applied && (JSON.stringify(state.applied.rules) !== JSON.stringify(rules));
    const summary = groups.length ? groups.join(' · ') : tr('Filter by creator, model, base model or prompt terms.', '제작자, 모델, 기반 모델, 프롬프트 단어로 필터링하세요.');
    return `<span class="curate-filter-summary-text" title="${esc(summary)}">${esc(summary)}</span>${pending ? `<span class="curate-filter-pending">${tr('Changes not applied', '변경사항 미적용')}</span>` : ''}`;
  }

  const creatorKey = value => String(value || '').normalize('NFKC').toLowerCase().replaceAll('ß', 'ss').replaceAll('ς', 'σ');
  const creatorSelected = creator => state.feed.rules.creators.some(item => creator.userId && item.userId === creator.userId || creatorKey(item.username) === creatorKey(creator.username));
  function creatorRulesView() {
    const selected = state.feed.rules.creators;
    return `<section class="curate-selector curate-creators" aria-labelledby="curate-creators-title">
      <div class="curate-creator-heading"><h3 id="curate-creators-title">${tr('Creators', '제작자')}</h3><span>${selected.length}</span></div>
      <div class="curate-chips curate-creator-chips">${selected.map((creator, index) => {
        const label = tr('Remove @', '@') + creator.username + (getLocale() === 'ko' ? ' 제거' : '');
        return `<span class="curate-creator-chip"><span>@${esc(creator.username)}</span><button type="button" class="button" data-curate="remove-creator" data-value="${index}" aria-label="${esc(label)}" title="${esc(label)}" ${actionBusy('remove-creator') ? 'disabled' : ''} data-curate-busy-control="false">×</button></span>`;
      }).join('') || `<small class="muted">${tr('Any creator', '모든 제작자')}</small>`}</div>
      <form data-curate-form="creator" class="curate-resource-search"><input name="query" data-curate-creator-query value="${esc(state.creatorQuery)}" aria-label="${tr('Find a creator', '제작자 찾기')}" placeholder="${tr('Search Civitai username', 'Civitai 사용자 이름 검색')}" required><button class="button">${tr('Find', '찾기')}</button></form>
      <div class="curate-suggestions">${state.creators.map((creator, index) => button((creatorSelected(creator) ? '✓ ' : '+ ') + '@' + esc(creator.username), 'add-creator', index, creatorSelected(creator))).join('')}</div>
    </section>`;
  }
  function rulesView() {
    if (!state.editor) return '';
    const rules = state.feed.rules;
    return `<aside id="curate-filters" class="curate-rules"><div class="curate-rules-scroll" data-curate-scroll="rules"><fieldset class="curate-rule-fields" ${state.busy && !activeQuery ? 'disabled' : ''}>${input(tr('Feed name', '피드 이름'), 'name', state.feed.name)}<p class="muted small">${tr('Choose any creator, any selected model or version, and any selected base model. Filled groups are combined. Every required prompt term must match.', '제작자·모델 또는 버전·기반 모델 그룹 안에서는 하나만 일치하면 됩니다. 지정한 그룹끼리는 모두 만족해야 하며 필수 프롬프트는 모든 단어가 일치해야 합니다.')}</p>${creatorRulesView()}<section class="curate-selector"><h3>${tr('Models and versions · up to 8', '모델과 버전 · 최대 8개')}</h3><div class="curate-chips">${rules.resources.map((resource, index) => `<span>${esc(resourceLabel(resource))}${button('×', 'remove-resource', index)}</span>`).join('') || `<small class="muted">${tr('Any model', '모든 모델')}</small>`}</div><form data-curate-form="resource" class="curate-resource-search"><input name="identity" value="${esc(state.resourceQuery)}" aria-label="${tr('Find a model or version', '모델 또는 버전 찾기')}" placeholder="${tr('Name, model:ID, version:ID, AIR, URL', '이름, model:ID, version:ID, AIR, URL')}"><button class="button" data-curate-busy-control="false" data-curate-busy-action="find-filter" ${actionBusy('find-filter') ? 'disabled' : ''}>${tr('Find', '찾기')}</button></form><div class="curate-resource-results">${state.resources.map((model, index) => `<article><strong>${esc(model.name)}</strong><small>${esc(model.creator)} · ${esc(model.type)}</small>${button(tr('Use model', '모델 사용'), 'add-model', index)}<div>${model.versions.map((version, vi) => button(esc(version.versionName || version.modelVersionId), 'add-version', `${index}:${vi}`)).join('')}</div></article>`).join('')}</div></section><section class="curate-selector"><h3>${tr('Base models · up to 8', '기반 모델 · 최대 8개')}</h3><div class="curate-chips">${rules.baseModels.map((base, index) => `<span>${esc(base)}${button('×', 'remove-base', index)}</span>`).join('') || `<small class="muted">${tr('Any base model', '모든 기반 모델')}</small>`}</div><form data-curate-form="base" class="curate-resource-search"><input name="base" list="curate-base-catalog" aria-label="${tr('Add a base model', '기반 모델 추가')}" placeholder="${tr('Select or enter a provider label', '제공자 분류 선택 또는 입력')}"><datalist id="curate-base-catalog">${state.catalog.baseModels.map(base => `<option value="${esc(base)}"></option>`).join('')}</datalist><button class="button">${tr('Add', '추가')}</button></form>${state.catalog.stale ? `<p class="small muted">${tr('The provider catalog is unavailable. Saved selections are retained.', '제공자 분류를 가져올 수 없습니다. 저장한 선택은 유지됩니다.')}</p>` : ''}</section>${input(tr('Require every prompt term · up to 12', '모든 단어 포함 · 최대 12개'), 'includeTerms', rules.includeTerms.join('\n'), true, tr('Comma or line separated', '쉼표 또는 줄바꿈으로 구분'))}${input(tr('Hide any matching prompt term · up to 12', '해당 단어가 있으면 제외 · 최대 12개'), 'excludeTerms', rules.excludeTerms.join('\n'), true)}<div class="curate-rule-pair"><label class="field"><span>${tr('Order', '정렬')}</span><select data-curate-field="sort">${state.catalog.sorts.map(sort => `<option ${rules.sort === sort ? 'selected' : ''}>${esc(sort)}</option>`).join('')}</select></label><label class="field"><span>${tr('Time window', '기간')}</span><select data-curate-field="period">${state.catalog.periods.map(period => `<option ${rules.period === period ? 'selected' : ''}>${esc(period)}</option>`).join('')}</select></label></div></fieldset></div><footer class="curate-filter-footer"><p class="muted small" data-curate-draft>${draftNotice()}</p><div class="curate-filter-primary">${button(tr('Apply filters', '필터 적용'), 'load', '', false, true)}${button(tr('Save feed', '피드 저장'), 'save')}</div>${state.feed.id ? `<div class="curate-filter-secondary">${button(tr('Restore saved', '저장 조건 복원'), 'restore', '', !canRestore())}${button(tr('Delete feed', '피드 삭제'), 'delete')}</div>` : ''}</footer></aside>`;
  }
  function metadataBadge(image) {
    // Old cached pages have no availability flag. Existing values prove presence;
    // empty normalized fields cannot prove that the provider supplied no metadata.
    const useful = value => typeof value === 'string' ? Boolean(value.trim()) : typeof value === 'boolean' || typeof value === 'number' && Number.isFinite(value);
    const hasValues = useful(image.prompt) || useful(image.negativePrompt) || Object.entries(image.meta || {}).some(([key, value]) => !['id', 'meta', 'resources', 'civitairesources', 'modelversionids', 'modelids', 'modelid', 'modelversionid', 'versionid'].includes(key.toLowerCase()) && useful(value));
    const status = ['present', 'none', 'unknown'].includes(image.metadataStatus) ? image.metadataStatus : hasValues ? 'present' : 'unknown';
    const pending = state.mode === 'featured' && image.enrichmentStatus === 'pending', failed = image.enrichmentStatus === 'failed';
    const label = status === 'present' ? tr('Metadata', '메타데이터') : status === 'none' ? tr('No public metadata', '공개 메타데이터 없음') : pending ? tr('Checking metadata…', '메타데이터 확인 중…') : failed ? tr('Metadata unavailable', '메타데이터 조회 실패') : tr('Metadata unconfirmed', '메타데이터 미확인');
    const help = status === 'present' ? tr('Public prompt or generation settings are available.', '공개된 프롬프트 또는 생성 설정이 있습니다.') : status === 'none' ? tr('Civitai returned no public prompt or generation settings for this image. The original file may still contain metadata.', 'Civitai에서 공개된 프롬프트나 생성 설정을 제공하지 않았습니다. 원본 파일의 메타데이터 유무를 뜻하지 않습니다.') : pending ? tr('Public image information is being checked automatically.', '공개 이미지 정보를 자동으로 확인하고 있습니다.') : failed ? tr('Image information could not be checked. Refresh this page to retry.', '이미지 정보를 확인하지 못했습니다. 목록을 새로고침하면 다시 조회합니다.') : tr('Metadata availability was not supplied in this response or older cache.', '이 응답이나 이전 캐시에 메타데이터 유무 정보가 없습니다.');
    return `<span id="curate-metadata-${image.id}" class="curate-metadata-badge ${status}" title="${esc(help)}">${label}</span>`;
  }
  function thumbnailUrl(url) {
    // Derive the small, static rendition from its registered media identity.
    // This also upgrades saved feed pages whose cached preview points at an
    // original file, without changing their detail/original image URL.
    return typeof url === 'string' ? url.replace(/^\/api\/civitai\/media\/[a-f0-9]{64}$/i, '$&/thumbnail') : null;
  }
  function imageCard(image) {
    const thumbnail = thumbnailUrl(image.previewUrl);
    return `<button type="button" class="curate-image-card${state.image?.id===image.id?' is-selected':''}" data-curate="image" data-value="${image.id}" aria-label="${esc(tr('Inspect image', '이미지 상세') + ' ' + image.id)}" aria-describedby="curate-metadata-${image.id}"><span class="curate-card-media">${thumbnail ? `<img src="${esc(thumbnail)}" alt="" loading="lazy" decoding="async" width="${image.width || 400}" height="${image.height || 500}">` : `<span class="curate-no-preview">${tr('Preview unavailable', '미리보기 없음')}</span>`}${metadataBadge(image)}</span><span class="curate-card-caption"><strong>${esc(image.username || 'Civitai')}</strong><small>${esc((image.createdAt || '').slice(0, 10))}</small></span></button>`;
  }
  function retainImageCard(previous, next, retryFailed = false) {
    if (!previous || previous.dataset.value !== next.dataset.value) return next;
    const oldImage = previous.querySelector('img');
    // A deliberate refresh may retry a failed thumbnail once. Ordinary paints
    // keep failed and still-loading images stable instead of creating retries.
    if (retryFailed && oldImage?.getAttribute('src') && oldImage.complete === true && oldImage.naturalWidth === 0) return next;
    if (previous.outerHTML === next.outerHTML) return previous;
    // Metadata and captions may change while the same thumbnail is displayed.
    // Keep its decoded image rather than restarting it for a badge update.
    const newImage = next.querySelector('img');
    if (oldImage && newImage && oldImage.outerHTML === newImage.outerHTML) newImage.replaceWith(oldImage);
    return next;
  }
  function orderControls(){if(state.mode!=='feed')return '';return '<div class="curate-result-order">'+[['sort',tr('Order','정렬'),state.catalog.sorts],['period',tr('Time window','기간'),state.catalog.periods]].map(([key,label,values])=>'<select data-curate-field="'+key+'" aria-label="'+label+'"'+(state.busy&&!activeQuery?' disabled':'')+'>'+values.map(value=>'<option'+(state.feed.rules[key]===value?' selected':'')+'>'+esc(value)+'</option>').join('')+'</select>').join('')+'</div>';}
  function resultsView() {
    const result = state.result, collection = state.mode === 'collection', featured = state.mode === 'featured';
    const title = featured ? tr('Featured Images', '추천 이미지') : collection ? state.collection?.name : state.applied?.name || state.feed.name || tr('Image feed', '이미지 피드');
    return `<section class="curate-results"><div class="toolbar curate-results-toolbar"><h2>${esc(title)}</h2>${state.mode === 'feed' && state.applied?.request?.rules ? `<span class="status-pill">${tr('Unsaved preview', '저장 전 미리보기')}</span>` : ''}<span class="status-pill">${state.images.length} ${tr('images', '이미지')}</span>${orderControls()}<div class="curate-results-actions">${collection ? iconButton(tr('Remove registration', '등록 해제'), 'remove-collection', 'x') : ''}${iconButton(tr('Refresh images', '이미지 새로고침'), 'load', 'rotate-ccw')}</div>${renderAssetViewSwitch({ options: [{ value: 'small', glyph: 'grid-2x2', label: tr('Small', '작게') }, { value: 'large', glyph: 'image', label: tr('Large', '크게') }], value: state.view, dataAttribute: 'data-value', actionAttributes: 'data-curate="view"', label: tr('Thumbnail size', '썸네일 크기'), icon, escapeHtml: esc })}</div>${collection ? `<p class="small muted">${esc(state.collection.creator || 'Civitai')} · ${tr('Image collection', '이미지 컬렉션')}${state.collection.itemCount != null ? ' · ' + esc(state.collection.itemCount) : ''}</p>` : ''}${state.error ? `<div class="notice warning" role="alert">${esc(state.error)} <div class="toolbar">${button(tr('Retry', '다시 시도'), 'load')}${state.errorAuth ? detailButton(tr('Civitai key settings', 'Civitai 키 설정'), 'key-settings') : ''}</div></div>` : ''}${state.mode === 'feed' ? `<div class="curate-filter-summary" data-curate-filter-summary>${filterSummary()}</div>` : ''}${featured ? `<p class="small muted">${tr('Featured images from the Civitai homepage.', 'Civitai 홈페이지에서 추천하는 이미지입니다.')}</p>` : ''}<div data-curate-query-status>${queryStatus()}</div><div data-curate-result-notes>${result && state.mode === 'feed' ? `<p class="small muted">${tr(`${result.streamCount} sources · ${result.scannedCount} images checked in the last request`, `소스 ${result.streamCount}개 · 마지막 요청에서 이미지 ${result.scannedCount}개 확인`)}${result.filteredLocally ? ' · ' + tr('Prompt terms are checked on fetched metadata.', '가져온 메타데이터에 프롬프트 조건을 적용합니다.') : ''}</p>${result.ordering === 'balanced' ? `<p class="small muted">${tr('Balanced mix of provider-ranked sources; this is not a single global popularity ranking.', '제공자가 정렬한 각 소스를 균형 있게 섞습니다. 전체 인기 순위는 아닙니다.')}</p>` : ''}` : ''}${result?.stale ? `<div class="notice warning small">${tr('Showing cached images. The latest request did not succeed.', '최근 요청을 완료하지 못해 캐시된 이미지를 표시합니다.')} ${esc(result.error || '')}${needsKey(result) ? detailButton(tr('Civitai key settings', 'Civitai 키 설정'), 'key-settings') : ''}</div>` : ''}</div><div class="curate-feed-scroll" data-curate-scroll="feed"><div class="curate-image-grid ${state.view}">${state.images.map(imageCard).join('')}</div><div data-curate-result-tail>${!state.images.length && !state.busy ? `<p class="curate-empty muted">${result ? result.nextCursor ? tr('No images in this batch. More pages are available.', '이번 결과에는 이미지가 없습니다. 다음 페이지를 확인할 수 있습니다.') : tr('No matching images in this source.', '이 소스에서 표시할 이미지가 없습니다.') : featured ? tr('Load featured images from Civitai.', 'Civitai 추천 이미지를 불러오세요.') : collection ? tr('Load this collection to browse its images.', '이 컬렉션의 이미지를 불러오세요.') : tr('Choose filters to combine creators and models, or browse images without filters.', '필터에서 제작자와 모델을 조합하거나 조건 없이 이미지를 둘러보세요.')}</p>${!result ? `<div class="curate-empty-actions">${button(tr('Browse images', '이미지 둘러보기'), 'load', '', false, true)}${state.mode === 'feed' && !state.editor ? button(tr('Choose filters', '필터 선택'), 'show-filters') : ''}</div>` : ''}` : ''}${state.cursor && !state.queryProgress && !state.result?.partial ? button(tr('Load more', '더 보기'), 'more') : ''}</div></div></section>`;
  }
  const resourceIdentity = resource => resource?.versionId ? `version:${resource.versionId}` : resource?.modelId ? `model:${resource.modelId}` : resource?.hash ? (resource.algorithm ? `hash:${resource.algorithm}:${resource.hash}` : resource.hash) : '';
  const detailButton = (label, action, value = '', disabled = false) => `<button type="button" class="button" data-curate="${action}" data-value="${esc(value)}" ${disabled?'disabled':''}>${label}</button>`;
  function relationEntries() {
    const entries=[],versions=new Map(),owned=entry=>state.relations[entry.index]?.candidates?.some(item=>['exact','resource'].includes(item.confidence));
    for(const [index,resource] of (state.image.resources||[]).entries()) {
      const remote=state.relations[index]?.remote,key=remote?.modelId&&remote?.versionId?`${remote.modelId}:${remote.versionId}`:null,entry={resource,index};
      if(key&&versions.has(key)) { const previous=versions.get(key);if(owned(entry)&&!owned(entries[previous]))entries[previous]=entry;continue; }
      if(key)versions.set(key,entries.length);entries.push(entry);
    }
    return entries;
  }
  function relationsView({compact=false}={}) {
    if (!state.image) return '';
    return `<h3>${tr('Models used','사용한 모델')}</h3>${state.relationBusy?`<p class="muted small" role="status">${tr('Checking linked models…','연관 모델 확인 중…')}</p>`:''}${state.relationError?`<p class="notice warning small">${esc(state.relationError)}</p>${detailButton(tr('Retry','다시 시도'),'retry-resources')}`:''}<div class="curate-related-grid">${relationEntries().map(({resource,index})=>{
      const match=state.relations[index],remote=match?.remote,attribution=match?.attribution,owned=match?.candidates?.find(item=>['exact','resource'].includes(item.confidence));
      const preview=owned?.previewSource==='local'&&owned.previewUrl||thumbnailUrl(remote?.previewUrl);
      const versionName=remote?.version||attribution?.versionName||resource.versionName;
      const linked=attribution?.source==='civitai-image-resources';
      const modelName=remote?.name||attribution?.name||owned?.name||resource.name||(resource.versionId?tr('Model version ','모델 버전 ')+resource.versionId:tr('Model','모델'));
      const modelId=attribution?.modelId||resource.modelId,versionId=attribution?.versionId||resource.versionId;
      const page=Number.isSafeInteger(modelId)&&modelId>0 ? `https://civitai.red/models/${modelId}${Number.isSafeInteger(versionId)&&versionId>0 ? '?modelVersionId='+versionId : ''}` : '';
      if(!remote&&!owned&&!linked&&!modelId&&!versionId)return state.relationBusy?'':`<article class="curate-unverified-reference"><strong>${tr('Model not identified','모델 미확인')}</strong><small>${esc(resource.name||resource.hash||'')}</small>${compact?'':`<p>${tr('The image records this name or hash, but its Civitai model version has not been confirmed.','이미지에 기록된 이름 또는 해시입니다. Civitai 모델 버전은 아직 확인되지 않았습니다.')}</p>`}${resource.name||resource.algorithm?detailButton(tr('Search Civitai','Civitai 검색'),'resource-search',index):''}</article>`;
      return `<article class="curate-related-card">${preview?`<img src="${esc(preview)}" alt="" loading="lazy" decoding="async">`:`<span class="curate-resource-placeholder" aria-hidden="true">${esc(previewNotice(remote?.previewStatus)||remote?.type||attribution?.type||resource.type||'MODEL')}</span>`}<div><strong title="${esc(modelName)}">${esc(modelName)}</strong>${versionName?`<small title="${esc(versionName)}">${esc(versionName)}</small>`:''}<span class="curate-presence ${owned?'owned':''}">${owned?tr('In your assets','내 자산에 있음'):linked?tr('Linked on Civitai','Civitai에 연결된 모델'):remote?tr('Not in your assets','내 자산에 없음'):tr('Identity from image','이미지에 기록된 정보')}</span>${linked&&!remote&&match?.error?`<small class="muted">${tr('Model page details unavailable.','모델 페이지의 추가 정보를 불러오지 못했습니다.')}</small>`:''}${owned?(compact?iconButton(tr('Open model','모델 열기'),'local-model','arrow-up-right',owned.id):detailButton(tr('Open model','모델 열기'),'local-model',owned.id)):linked&&!remote&&page?`<a class="button curate-provider-link" href="${esc(page)}" target="_blank" rel="noopener noreferrer">${tr('View on Civitai','Civitai에서 보기')} ↗</a>`:(remote?.versionId||resourceIdentity(resource))?(compact?iconButton(remote?.metadataOnly===true ? tr('Model details','모델 상세정보') : tr('Details & download','상세정보 및 다운로드'),'resource-search','arrow-up-right',index):detailButton(remote?.metadataOnly===true ? tr('Model details','모델 상세정보') : tr('Details & download','상세정보 및 다운로드'),'resource-search',index)):`<small class="muted">${tr('No Civitai ID recorded','Civitai 식별자 없음')}</small>`}</div></article>`;
    }).join('')}</div>${!state.image.resources?.length&&!state.relationBusy&&!state.imageBusy?`<p class="muted small">${tr('No linked model identities are available for this image.','이 이미지에는 확인 가능한 모델 식별자가 없습니다.')}</p>`:''}`;
  }
  function quickPreviewView() {
    const image=state.image,index=state.images.findIndex(item=>item.id===image?.id);
    const heading='<h2>'+tr('Quick preview','빠른 보기')+'</h2>';
    if(!image)return '<aside class="curate-quick-preview is-empty" aria-label="'+tr('Quick preview','빠른 보기')+'"><header class="curate-quick-toolbar">'+heading+'</header><div class="curate-quick-empty">'+icon('image')+'<p>'+tr('Select an image to see its prompt and models.','이미지를 선택하면 프롬프트와 사용한 모델을 확인할 수 있어요.')+'</p></div></aside>';
    return `<aside class="curate-quick-preview" aria-label="${tr('Quick preview','빠른 보기')}"><header class="curate-quick-toolbar">${heading}<div>${iconButton(tr('Previous','이전'),'previous-image','chevron-left','',index<=0)}${iconButton(tr('Next','다음'),'next-image','chevron-right','',index+1>=state.images.length)}${button(tr('Details','상세 열기'),'full-detail','',false,true)}${iconButton(tr('Clear selection','선택 해제'),'close-image','x')}</div></header><div class="curate-quick-body" data-curate-scroll="quick"><button type="button" class="curate-quick-image" data-curate="original" aria-label="${tr('Enlarge image','이미지 확대')}">${image.previewUrl?`<img src="${esc(image.previewUrl)}" alt="${esc(image.username||'Civitai')}">`:icon('image')}</button><div class="curate-quick-creator"><a href="https://civitai.red/user/${encodeURIComponent(image.username||'')}" target="_blank" rel="noopener noreferrer" title="${tr('Creator page','제작자 페이지')}"><strong>${esc(image.username||'Civitai')}</strong><small>${image.width>0&&image.height>0?esc(image.width)+' × '+esc(image.height):''}${image.createdAt?' · '+esc(image.createdAt.slice(0,10)):''}</small></a>${button(tr('Add to feed','피드에 추가'),'creator-feed','',!image.username)}</div><div class="curate-quick-primary">${button(tr('Use this prompt','이 프롬프트로 만들기'),'prompt','',!image.prompt,true)}<a class="button" href="https://civitai.red/images/${encodeURIComponent(image.id)}" target="_blank" rel="noopener noreferrer">${tr('Civitai image','Civitai에서 열기')}${icon('arrow-up-right')}</a></div><section class="curate-quick-prompt"><header><h3>${tr('Public prompt','공개 프롬프트')}</h3>${iconButton(tr('Copy prompt','프롬프트 복사'),'copy-prompt','copy','',!image.prompt)}</header>${state.imageBusy?`<p class="muted small" role="status">${tr('Loading image details…','이미지 상세정보 불러오는 중…')}</p>`:''}${state.imageError?`<div class="notice warning small" role="alert">${esc(state.imageError)}${detailButton(tr('Retry details','상세정보 다시 불러오기'),'retry-image')}</div>`:''}<div class="curate-quick-prompt-box"><p class="curate-quick-prompt-text">${esc(image.prompt||(image.metadataStatus==='unknown'?tr('Details not checked yet.','상세정보를 확인하고 있습니다.'):tr('No public prompt metadata','공개된 프롬프트 정보 없음')))}</p></div></section><section class="curate-quick-resources" data-curate-relations>${relationsView({compact:true})}</section></div></aside>`;
  }
  function filterbarView() {
    if(state.mode!=='feed')return '';
    const rules=state.feed.rules,choice=(label,value,focus)=>`<div class="curate-filter-field"><span>${label}</span><button type="button" class="button" data-curate="editor" data-value="${focus}" title="${esc(label+': '+value)}"><span>${esc(value)}</span>${icon('chevron-down')}</button></div>`;
    return `<div class="curate-filterbar">${choice(tr('Creators','제작자'),rules.creators.length?tr(rules.creators.length+' selected',rules.creators.length+'명 선택'):tr('Any creator','모든 제작자'),'creators')}${choice(tr('Model','모델'),rules.resources.length===1?resourceLabel(rules.resources[0]):rules.resources.length?tr(rules.resources.length+' selected',rules.resources.length+'개 선택'):tr('Any model','모든 모델'),'resources')}${choice(tr('Base model','기반 모델'),rules.baseModels.length===1?rules.baseModels[0]:rules.baseModels.length?tr(rules.baseModels.length+' selected',rules.baseModels.length+'개 선택'):tr('Any base model','모든 기반 모델'),'baseModels')}<label class="curate-filter-term"><span>${tr('Prompt includes','프롬프트에 포함')}</span><input data-curate-field="includeTerms" value="${esc(rules.includeTerms.join(', '))}" placeholder="${tr('Words or phrases','단어 또는 문구')}"></label><div class="curate-filter-actions">${button(tr('Apply filters','필터 적용'),'load','',false,true)}${button(tr('Save feed','피드 저장'),'save')}${iconButton(tr('All filters','전체 필터'),'editor','sliders-horizontal')}</div></div>`;
  }
  function filtersDialogView(){return state.editor&&state.mode==='feed'&&!state.fullDetail?`<dialog class="curate-filters-dialog" aria-labelledby="curate-filters-title"><header><h2 id="curate-filters-title">${tr('Feed filters','피드 필터')}</h2>${iconButton(tr('Close filters','필터 닫기'),'close-filters','x')}</header><div class="curate-filter-dialog-body">${rulesView()}</div></dialog>`:'';}
  function extraMetadataView(meta={}) {
    const entries=Object.entries(meta),simple=entries.filter(([,value])=>value==null||typeof value!=='object'&&String(value).length<=200),extra=entries.filter(row=>!simple.includes(row));
    return `<dl class="curate-facts">${simple.map(([key,value])=>`<div><dt>${esc(key)}</dt><dd>${esc(value)}</dd></div>`).join('')||`<p class="muted small">${tr('Not recorded','기록 없음')}</p>`}</dl>${extra.length?`<details class="curate-extra-metadata"><summary>${tr('Workflow & additional metadata','워크플로 및 추가 메타데이터')}</summary>${extra.map(([key,value])=>`<h4>${esc(key)}</h4><pre>${esc(typeof value==='object'?JSON.stringify(value,null,2):value)}</pre>`).join('')}</details>`:''}`;
  }
  function detailView() {
    const image=state.image,index=state.images.findIndex(item=>item.id===image.id);
    return `<section class="curate-detail" aria-label="${tr('Curated image details','큐레이팅 이미지 상세')}"><header class="curate-detail-header">${detailButton('← '+(state.mode === 'featured' ? tr('Back to Featured','추천 이미지로 돌아가기') : state.mode === 'collection' ? tr('Back to collection','컬렉션으로 돌아가기') : tr('Back to feed','피드로 돌아가기')),'back-preview')}<span class="muted small">${index+1} / ${state.images.length}</span><div class="toolbar">${detailButton('‹ '+tr('Previous','이전'),'previous-image','',index<=0)}${detailButton(tr('Next','다음')+' ›','next-image','',index+1>=state.images.length)}${detailButton(tr('Copy prompt','프롬프트 복사'),'copy-prompt','',!image.prompt)}${detailButton(tr('Use this prompt','이 프롬프트로 만들기'),'prompt','',!image.prompt)}</div></header><div class="curate-detail-source">${renderCivitaiCreatorActions({ username: image.username, imageId: image.id, creatorLabel: tr('Image creator', '이미지 제작자'), actionAttribute: 'data-curate="creator-feed"' })}</div><div class="curate-detail-grid" data-curate-scroll="detail"><div class="curate-detail-visual">${image.previewUrl?`<button class="curate-hero" data-curate="original" aria-label="${tr('Enlarge image','이미지 확대')}"><img src="${esc(image.previewUrl)}" alt="${esc(image.username)}"></button>`:''}<div class="curate-image-caption">${image.width>0&&image.height>0?`<span>${image.width} × ${image.height}</span>`:''}<span>${esc((image.createdAt||'').slice(0,10))}</span></div></div><div class="curate-detail-info" data-curate-scroll="info" tabindex="0"><h2>${tr('Prompt','프롬프트')}</h2>${state.imageBusy ? `<p class="small muted" role="status">${tr('Loading image details…','이미지 상세정보 불러오는 중…')}</p>` : ''}${state.imageError ? `<div class="notice warning small" role="alert">${esc(state.imageError)} ${detailButton(tr('Retry details','상세정보 다시 불러오기'),'retry-image')}</div>` : ''}<p class="curate-prompt">${esc(image.prompt||(image.metadataStatus === 'unknown' ? tr('Prompt metadata has not been confirmed.','프롬프트 메타데이터를 아직 확인하지 못했습니다.') : tr('No public prompt metadata','공개된 프롬프트 정보 없음')))}</p>${image.promptTruncated?`<p class="muted small">${tr('The displayed prompt is truncated.','표시된 프롬프트는 일부 생략되었습니다.')}</p>`:''}${image.negativePrompt?`<details><summary>${tr('Negative prompt','네거티브 프롬프트')}</summary><p class="curate-prompt">${esc(image.negativePrompt)}</p></details>`:''}<h3>${tr('Generation settings','생성 설정')}</h3>${extraMetadataView(image.meta)}<h3>${tr('Why this image matched','선택된 이유')}</h3><div class="curate-reasons">${(image.reasons||[]).map(reason=>`<span class="status-pill">${esc(reason.label)}</span>`).join('')}</div></div><aside class="curate-detail-related" data-curate-scroll="related" data-curate-relations tabindex="0">${relationsView()}</aside></div></section>${state.original?`<dialog class="curate-original" aria-label="${tr('Enlarged image','확대 이미지')}">${detailButton(tr('Close','닫기'),'close-original')}<img src="${esc(image.previewUrl)}" alt="${esc(image.username)}"></dialog>`:''}`;
  }
  const previewNotice = status => status === 'filtered' ? tr('Hidden by content ratings', '콘텐츠 등급 설정으로 숨김') : status === 'unrated' ? tr('Content rating unavailable', '콘텐츠 등급 정보 없음') : '';
  function libraryView() {
    const feedRow = feed => `<div class="curate-library-row ${state.mode === 'feed' && state.feed.id === feed.id ? 'selected' : ''}"><button type="button" data-curate="select-feed" data-value="${esc(feed.id)}" ${state.mode === 'feed' && state.feed.id === feed.id ? 'aria-current="true"' : ''}><span>${esc(feed.name)}</span></button><button type="button" class="curate-star ${feed.favorite ? 'favorite' : ''}" data-curate="favorite" data-value="${esc(feed.id)}" aria-pressed="${Boolean(feed.favorite)}" aria-label="${esc((feed.favorite ? tr('Remove favorite: ', '즐겨찾기 해제: ') : tr('Favorite: ', '즐겨찾기: ')) + feed.name)}" data-curate-busy-control="false" ${state.busy ? 'disabled' : ''}>${feed.favorite ? '★' : '☆'}</button></div>`;
    const displayedCollections = state.collectionOrderDraft ? state.collectionOrderDraft.map(id => state.collections.find(item => item.id === id)).filter(Boolean) : state.collections;
    const collectionRow = (item, index) => `<div class="curate-collection-row ${state.mode === 'collection' && state.collection?.id === item.id ? 'selected' : ''}"><button type="button" class="curate-collection-link" data-curate="select-collection" data-value="${item.id}" ${state.mode === 'collection' && state.collection?.id === item.id ? 'aria-current="true"' : ''}>${item.previewUrl ? `<img src="${esc(thumbnailUrl(item.previewUrl))}" alt="" loading="lazy" decoding="async">` : `<span class="curate-collection-symbol" title="${esc(previewNotice(item.previewStatus))}" aria-hidden="true">▧</span>`}<span><strong>${esc(item.name)}</strong><small>${esc(item.creator || 'Civitai')}${item.itemCount != null ? ' · ' + esc(item.itemCount) : ''}</small>${previewNotice(item.previewStatus) ? `<small>${previewNotice(item.previewStatus)}</small>` : ''}</span></button>${state.collectionOrderDraft ? `<div class="curate-collection-order">${iconButton(tr('Move up: ', '위로 이동: ') + item.name, 'move-collection-up', 'chevron-up', item.id, index === 0)}${iconButton(tr('Move down: ', '아래로 이동: ') + item.name, 'move-collection-down', 'chevron-down', item.id, index === displayedCollections.length - 1)}</div>` : ''}</div>`;
    return `<aside class="curate-library" id="curate-library"  aria-label="${tr('Curate library', '큐레이팅 라이브러리')}"><div class="curate-library-scroll" data-curate-scroll="library"><button type="button" class="curate-draft-link curate-featured-link ${state.mode === 'featured' ? 'selected' : ''}" data-curate="featured" ${state.mode === 'featured' ? 'aria-current="true"' : ''}><span aria-hidden="true">${icon('sparkles')}</span>${tr('Featured Images', '추천 이미지')}</button>${state.draftCreated && !state.feed.id ? `<button type="button" class="curate-draft-link ${state.mode === 'feed' ? 'selected' : ''}" data-curate="select-feed" data-value="">${tr('Unsaved feed', '저장 전 피드')}${state.dirty ? ' ·' : ''}</button>` : ''}<section><div class="curate-library-section"><h3>${tr('Favorites', '즐겨찾기')}</h3><span>${state.feeds.filter(feed => feed.favorite).length}</span></div>${state.feeds.filter(feed => feed.favorite).map(feedRow).join('') || `<p>${tr('Star a saved feed to pin it here.', '저장한 피드의 별을 눌러 여기에 고정하세요.')}</p>`}</section><section><div class="curate-library-section"><h3>${tr('Saved feeds', '저장된 피드')}</h3>${headerNew?'':iconButton(tr('New feed', '새 피드'), 'new', 'plus')}</div>${state.feeds.filter(feed => !feed.favorite).map(feedRow).join('') || `<p>${tr('Create a feed to save your own filters.', '새 피드를 만들어 나만의 필터를 저장하세요.')}</p>`}</section><section><div class="curate-library-section"><h3>${tr('Image collections', '이미지 컬렉션')}</h3><div class="curate-collection-actions">${!state.collectionOrderDraft ? button(tr('Reorder', '순서 수정'), 'edit-collection-order', '', state.collections.length < 2) + iconButton(tr('Add collection', '컬렉션 등록'), 'add-collection', 'plus') : ''}</div></div>${state.collectionOrderDraft ? `<div class="curate-collection-order-toolbar">${button(tr('Save order', '순서 저장'), 'save-collection-order', '', false, true)}${button(tr('Cancel', '취소'), 'cancel-collection-order')}</div>` : ''}${state.collectionOrderError ? `<p class="notice warning small" role="alert">${esc(state.collectionOrderError)}</p>` : ''}${state.collectionsError ? `<p class="notice warning small">${esc(state.collectionsError)}</p>${detailButton(tr('Retry', '다시 시도'), 'reload-collections')}${state.collectionsAuth ? detailButton(tr('Key settings', '키 설정'), 'key-settings') : ''}` : ''}${displayedCollections.map(collectionRow).join('')}${!state.collections.length && !state.collectionsError ? `<p>${tr('Register a Civitai image collection by URL or ID.', 'Civitai 이미지 컬렉션의 주소나 ID로 등록하세요.')}</p>` : ''}</section></div></aside>`;
  }
  function collectionDialogView() {
    if (!state.collectionDialog) return '';
    return `<dialog class="curate-collection-dialog" aria-labelledby="curate-collection-title"><header><h2 id="curate-collection-title">${tr('Add image collection', '이미지 컬렉션 등록')}</h2>${detailButton(tr('Close', '닫기'), 'close-collection-dialog')}</header><div class="curate-collection-dialog-body"><p class="muted small">${tr('Register an image collection to revisit it here. This does not download its images.', '이미지 컬렉션을 등록하면 이곳에서 다시 볼 수 있습니다. 이미지 파일을 다운로드하지 않습니다.')}</p><form data-curate-form="collection-register"><label class="field"><span>${tr('Civitai collection URL or ID', 'Civitai 컬렉션 주소 또는 ID')}</span><input name="identity" data-curate-collection-field="collectionIdentity" value="${esc(state.collectionIdentity)}" placeholder="https://civitai.com/collections/12345" required ${state.collectionBusy ? 'disabled' : ''}></label><button class="button primary" ${state.collectionBusy ? 'disabled' : ''}>${tr('Register collection', '컬렉션 등록')}</button></form>${state.collectionBusy ? `<p role="status" class="small muted">${tr('Checking Civitai…', 'Civitai 확인 중…')}</p>` : ''}${state.collectionError ? `<div class="notice warning" role="alert">${esc(state.collectionError)}${state.collectionAuth ? detailButton(tr('Civitai key settings', 'Civitai 키 설정'), 'key-settings') : ''}</div>` : ''}<details ${state.collectionSearched ? 'open' : ''}><summary>${tr('Search image collections', '이미지 컬렉션 검색')}</summary><form class="curate-collection-search" data-curate-form="collection-search"><input name="query" data-curate-collection-field="collectionQuery" ${state.collectionBusy ? 'disabled' : ''} value="${esc(state.collectionQuery)}" aria-label="${tr('Collection name', '컬렉션 이름')}" placeholder="${tr('Collection name', '컬렉션 이름')}"><select name="sort" data-curate-collection-field="collectionSort" ${state.collectionBusy ? 'disabled' : ''} aria-label="${tr('Sort collections', '컬렉션 정렬')}">${['Most Followers', 'Newest'].map(sort => `<option value="${sort}" ${state.collectionSort === sort ? 'selected' : ''}>${sort === 'Newest' ? tr('Newest', '최신순') : tr('Most Followers', '팔로워순')}</option>`).join('')}</select><button class="button" ${state.collectionBusy ? 'disabled' : ''}>${tr('Search', '검색')}</button></form>${state.collectionSort === 'Most Followers' ? `<p class="muted small">${tr('Most Followers shows the first page. Use Newest for more pages.', '팔로워순은 첫 페이지만 제공됩니다. 다음 페이지는 최신순에서 확인하세요.')}</p>` : ''}<p class="muted small" data-collection-search-draft>${collectionSearchNotice()}</p><div class="curate-collection-search-results">${state.collectionResults.map(item => `<article>${item.previewUrl ? `<img src="${esc(thumbnailUrl(item.previewUrl))}" alt="" loading="lazy" decoding="async">` : ''}<div><strong>${esc(item.name)}</strong><small>${esc(item.creator || 'Civitai')}</small>${previewNotice(item.previewStatus) ? `<small>${previewNotice(item.previewStatus)}</small>` : ''}</div>${detailButton(state.collections.some(saved => saved.id === item.id) ? tr('Registered', '등록됨') : tr('Register', '등록'), 'register-collection', item.id, state.collectionBusy || state.collections.some(saved => saved.id === item.id))}</article>`).join('')}${state.collectionSearched && !state.collectionResults.length && !state.collectionBusy && !state.collectionError ? `<p class="muted small">${tr('No image collections found.', '검색된 이미지 컬렉션이 없습니다.')}</p>` : ''}</div>${state.collectionCursor ? detailButton(tr('Load more', '더 보기'), 'collection-search-more', '', state.collectionBusy) : ''}</details></div></dialog>`;
  }
  function render() {
    const heading = `<header class="studio-heading civitai-studio-heading"><div><span class="studio-kicker">CIVITAI / ${tr('CURATE', '큐레이션')}</span><h1>${tr('Curate', '큐레이션')}</h1></div><p>${tr('Build feeds around what inspires you.', '영감을 주는 이미지로 나만의 피드를 구성하세요.')}</p></header>`;
    if (!contentRatings.configured) return `<div class="curate-live">${heading}<section class="curate-empty curate-ratings-gate panel"><span class="curate-gate-icon" aria-hidden="true">${icon('sliders-horizontal')}</span><h2>${tr('Choose content ratings to browse Civitai', 'Civitai를 탐색할 콘텐츠 등급을 선택하세요')}</h2><p class="muted">${tr('Your selection applies to Search, Curate, and image collections.', '선택한 등급은 검색, 큐레이션, 이미지 컬렉션에 함께 적용됩니다.')}</p>${detailButton(tr('Choose content ratings', '콘텐츠 등급 선택'), 'content-ratings')}</section></div>`;
    const library=`${state.libraryError?`<div class="notice warning small" role="alert">${tr('The saved feed library could not be loaded.','저장된 피드 목록을 불러오지 못했습니다.')} ${esc(state.libraryError)} ${button(tr('Retry library','목록 다시 불러오기'),'retry-library','',state.libraryLoading)}</div>`:''}${libraryView()}`;
    const browsingContent=`<div class="curate-browse-grid has-preview"><div class="curate-layout">${filterbarView()}${resultsView()}</div>${quickPreviewView()}</div>`;
    return `<div class="curate-live">${heading}<div class="curate-shell" ${region.layoutAttributes()}>${region.render({id:'curate-sidebar',className:'curate-sidebar',heading:false,content:library})}<main class="curate-main"><div data-curate-query-detail${state.image?' data-curate-query-status':''}>${state.image&&state.fullDetail?queryStatus():''}</div>${state.image&&state.fullDetail?detailView():browsingContent}</main></div>${filtersDialogView()}${collectionDialogView()}${state.original&&!state.fullDetail&&state.image?originalDialogView():''}</div>`;
  }
  function originalDialogView(){const image=state.image;return `<dialog class="curate-original" aria-label="${tr('Enlarged image','확대 이미지')}">${iconButton(tr('Close','닫기'),'close-original','x')}<img src="${esc(image.previewUrl)}" alt="${esc(image.username||'Civitai')}"></dialog>`;}

  // Keep the mounted workbench and decoded media attached. Selection and
  // metadata updates must not rebuild the library, feed or focused inputs.
  const dialogBindings = new WeakSet();
  function viewNodeKey(node) {
    if (node.nodeType !== 1) return '';
    if (node.id) return 'id:' + node.id;
    if (node.hasAttribute('data-curate')) return 'action:' + node.dataset.curate + ':' + (node.dataset.value || '');
    if (node.hasAttribute('data-curate-scroll')) return 'scroll:' + node.dataset.curateScroll;
    if (node.tagName === 'IMG') return 'image:' + node.getAttribute('src');
    if (node.tagName === 'DIALOG') return 'dialog:' + node.className;
    return '';
  }
  function patchViewNode(current, next, retryFailedThumbnails, preserveInput) {
    if (current.nodeType !== next.nodeType || current.nodeName !== next.nodeName) { current.replaceWith(next); return; }
    if (current.nodeType !== 1) { if (current.nodeValue !== next.nodeValue) current.nodeValue = next.nodeValue; return; }
    if (retryFailedThumbnails && current.matches('.curate-image-card')) {
      const image = current.querySelector('img');
      if (image?.getAttribute('src') && image.complete === true && image.naturalWidth === 0) { current.replaceWith(next); return; }
    }
    const form = ['INPUT','TEXTAREA','SELECT'].includes(current.tagName);
    const value = form ? next.value : undefined, checked = current.tagName === 'INPUT' ? next.checked : undefined;
    if (retryFailedThumbnails || !current.isEqualNode(next)) {
      const retained = name => current.tagName === 'DIALOG' && name === 'open'
        || current.hasAttribute('data-civitai-region-layout') && name === 'style';
      for (const attr of [...current.attributes]) if (!retained(attr.name) && !next.hasAttribute(attr.name)) current.removeAttribute(attr.name);
      for (const attr of [...next.attributes]) if (!retained(attr.name) && current.getAttribute(attr.name) !== attr.value) current.setAttribute(attr.name, attr.value);
      patchViewChildren(current, next, retryFailedThumbnails, preserveInput);
    }
    if (form && !preserveInput && current.value !== value) current.value = value;
    if (checked !== undefined && current.checked !== checked) current.checked = checked;
  }
  function patchViewChildren(current, next, retryFailedThumbnails = false, preserveInput = false) {
    const children = [...next.childNodes], keyed = new Map([...current.childNodes].map(node => [viewNodeKey(node), node]).filter(([key]) => key));
    const used = new Set();
    for (const [index, child] of children.entries()) {
      const key = viewNodeKey(child), positional = current.childNodes[index];
      const existing = key ? keyed.get(key) : positional && !viewNodeKey(positional) && !used.has(positional) ? positional : null;
      if (!existing) { current.insertBefore(child, current.childNodes[index] || null); used.add(child); continue; }
      if (current.childNodes[index] !== existing) current.insertBefore(existing, current.childNodes[index] || null);
      patchViewNode(existing, child, retryFailedThumbnails, preserveInput);
      used.add(current.childNodes[index]);
    }
    for (const node of [...current.childNodes]) if (!used.has(node)) node.remove();
  }
  function paint({ retryFailedThumbnails = false, preserveInput = false } = {}) {
    if (!host?.isConnected) return;
    const scrolls=['feed','rules','library','detail','info','related','quick'].map(name=>{
      const panel=host.querySelector(`[data-curate-scroll="${name}"]`);
      if(name in sidebarScroll){if(panel&&!panel.closest?.('[hidden]'))sidebarScroll[name]=panel.scrollTop;return[name,sidebarScroll[name]];}
      return[name,panel?.scrollTop];
    });
    if (host.ownerDocument?.createElement && host.replaceChildren) {
      const template = host.ownerDocument.createElement('template'); template.innerHTML = render();
      patchViewChildren(host, template.content, retryFailedThumbnails, preserveInput);
    } else host.innerHTML=render();
    region.restore(host);
    for(const [name,top] of scrolls){const panel=host.querySelector(`[data-curate-scroll="${name}"]`);if(panel&&top!=null)panel.scrollTop=top;}
    if(headerNew)headerNew.disabled=state.busy||!contentRatings.configured;
    if(state.original||state.collectionDialog||state.editor&&state.mode==='feed'&&!state.fullDetail){const dialog=host.querySelector(state.collectionDialog?'.curate-collection-dialog':state.original?'.curate-original':'.curate-filters-dialog');if(dialog&&!dialog.open)dialog.showModal();if(dialog&&!dialogBindings.has(dialog)){dialogBindings.add(dialog);dialog.addEventListener('cancel',event=>{event.preventDefault();if(state.collectionDialog){state.collectionDialog=false;dialogEpoch++;state.collectionBusy=false;}else if(state.original)state.original=false;else setFiltersVisible(false);paint();});}}
  }
  function paintRelations(){
    const target=host?.querySelector('[data-curate-relations]');if(!target)return;
    const markup=relationsView({compact:Boolean(target.closest('.curate-quick-preview'))});
    if(host.ownerDocument?.createElement&&target.childNodes){const template=host.ownerDocument.createElement('template');template.innerHTML=markup;patchViewChildren(target,template.content);}
    else target.innerHTML=markup;
  }
  async function loadRelations(force=false) {
    const image=state.image;if(!image)return;const token=++detailEpoch,cached=relations.get(image.id);
    if(cached&&!force){image.resources=cached.references;state.relations=cached.items;state.relationBusy=false;paintRelations();return;}
    state.relationBusy=true;state.relationError='';paintRelations();
    try {
      const data=await api('resources',{imageId:image.id,references:image.resources||[],remote:true});
      if(token!==detailEpoch||state.image?.id!==image.id)return;
      image.resources=data.references||image.resources||[];state.relations=data.items||[];
      state.relationError=data.warnings?.length?(data.items?.some(item=>item.attribution) ? tr('Linked models are shown below. Some model page details are unavailable.','확인된 사용 모델을 아래에 표시했습니다. 일부 모델 페이지의 추가 정보는 불러오지 못했습니다.') : tr('Some model information could not be loaded. Known identities remain available.','일부 모델 정보를 불러오지 못했습니다. 확인된 식별자는 유지됩니다.')):'';
      if(!state.relationError){while(relations.size>=100)relations.delete(relations.keys().next().value);relations.set(image.id,{references:image.resources,items:state.relations});}
    }catch(error){if(token===detailEpoch&&error.name!=='AbortError')state.relationError=error.message;}
    finally{if(token===detailEpoch){state.relationBusy=false;paintRelations();}}
  }
  function showImage(id,{fullDetail=false}={}){const image=state.images.find(item=>item.id===Number(id));if(!image)return;if(!state.image){feedScroll=host?.querySelector('[data-curate-scroll="feed"]')?.scrollTop||0;returnImage=image.id;}state.image=image;state.fullDetail=fullDetail;state.imageBusy=false;state.imageError='';state.relations=relations.get(image.id)?.items||[];state.relationBusy=false;state.relationError='';state.original=false;paint({preserveInput:true});if(state.mode==='featured'&&image.enrichmentStatus!=='complete')void loadFeaturedImage(image);else void loadRelations();}
  function paintImageDetails() {
    const focused = globalThis.document?.activeElement;
    const action = host?.contains?.(focused) ? focused?.dataset?.curate : null, value = focused?.dataset?.value;
    paint({preserveInput:true});
    if (action) [...(host?.querySelectorAll?.('[data-curate]') || [])].find(node => node.dataset.curate === action && node.dataset.value === value)?.focus?.({ preventScroll: true });
  }
  async function loadFeaturedImage(image) {
    const token = ++detailEpoch;
    state.imageBusy = true; state.imageError = ''; paintImageDetails();
    try {
      const data = await api(`featured/images/${image.id}`);
      if (token !== detailEpoch || state.image?.id !== image.id || state.mode !== 'featured') return;
      if (data.image?.id !== image.id) throw new Error(tr('The image details did not match this image.', '상세정보의 이미지가 일치하지 않습니다.'));
      // Detail reads enrich metadata; keep the same homepage image delivery
      // route instead of replacing a working thumbnail with an original file.
      const enriched={...data.image,previewUrl:image.previewUrl||data.image.previewUrl,
        width:data.image.width||image.width,height:data.image.height||image.height};
      Object.assign(image, enriched, {enrichmentStatus: data.image.enrichmentStatus || 'complete'});
    } catch (error) {
      if (token !== detailEpoch || error.name === 'AbortError') return;
      state.imageError = error.message;
    } finally {
      if (token === detailEpoch && state.image?.id === image.id) { state.imageBusy = false; paintImageDetails(); if (!state.imageError) void loadRelations(); }
    }
  }
  function closeImage(){
    const focused=host?.ownerDocument?.activeElement, restoreFocus=Boolean(focused?.closest?.('.curate-quick-preview,.curate-detail,.curate-original'));
    const scroll=host?.querySelector('[data-curate-scroll="feed"]')?.scrollTop;
    detailEpoch++;state.image=null;state.fullDetail=false;state.original=false;paint({preserveInput:true});
    const list=host?.querySelector('[data-curate-scroll="feed"]');if(list)list.scrollTop=scroll??feedScroll;
    if(restoreFocus&&!focused.isConnected)host?.querySelector(`[data-curate="image"][data-value="${returnImage}"]`)?.focus?.({preventScroll:true});
  }
  function dirty() { state.dirty = true; state.cursor = null; const summary = host?.querySelector('[data-curate-filter-summary]'); if (summary) summary.innerHTML = filterSummary(); const count = host?.querySelector('[data-curate-filter-count]'); if (count) count.textContent = filterCount(); const notice = host?.querySelector('[data-curate-draft]'); if (notice) notice.textContent = draftNotice(); const restore = host?.querySelector('[data-curate="restore"]'); if (restore) { restore.disabled = !canRestore(); restore.dataset.curateBusyControl = String(!canRestore()); } host?.querySelector('[data-curate="more"]')?.remove(); }
  function cancelRemoteQuery(id) {
    if (!id) return;
    // Cancellation must survive aborting this view's normal request controller.
    void fetch(`/api/civitai/curate/queries/${encodeURIComponent(id)}`, { method: 'DELETE', headers: { 'X-AWIW-Request': '1' }, signal: AbortSignal.timeout(5000), keepalive: true }).catch(() => {});
  }
  function stopFeaturedSync() {
    const sync = featuredSync; if (!sync) return;
    featuredSync = null; sync.request.abort(); clearTimeout(sync.timer); sync.wake?.();
  }
  function featuredProgress() {
    if (!state.result) return;
    const completed = state.images.filter(image => image.enrichmentStatus === 'complete').length;
    const failed = state.images.filter(image => image.enrichmentStatus === 'failed').length;
    const pending = state.images.filter(image => image.enrichmentStatus === 'pending').length;
    state.result = { ...state.result, enrichment: { ...state.result.enrichment, total: state.images.length, completed, failed, pending,
      status: pending ? 'running' : failed ? 'partial' : 'complete', cacheError: state.featuredPages.find(page => page.result.enrichment?.cacheError)?.result.enrichment.cacheError || null } };
  }
  function failFeaturedPage(page) {
    page.stopped = true;
    const ids = new Set((page.result.items || []).map(image => image.id));
    for (const image of state.images) if (ids.has(image.id) && image.enrichmentStatus === 'pending') image.enrichmentStatus = 'failed';
    state.featuredSyncError = tr('Image information could not be refreshed. Refresh the list to retry.', '이미지 정보를 갱신하지 못했습니다. 목록을 새로고침하면 다시 조회합니다.');
  }
  function watchFeaturedPage(page, more = false) {
    stopFeaturedSync();
    if (page) {
      if (!more) state.featuredPages = [];
      if (page.syncId) {
        state.featuredPages = state.featuredPages.filter(saved => saved.id !== page.syncId);
        // Featured contains at most 100 images, delivered in pages of 24.
        state.featuredPages = [...state.featuredPages, { id: page.syncId, result: page, signature: JSON.stringify(page), polls: 0, expires: Date.now() + 10 * 60_000 }].slice(-5);
      }
    }
    if (state.mode !== 'featured') return;
    const pendingPages = () => state.featuredPages.filter(saved => !saved.stopped && saved.result.enrichment?.pending);
    for (const saved of pendingPages()) if (saved.result.enrichment.status === 'idle') failFeaturedPage(saved);
    featuredProgress();
    if (!pendingPages().length) return;
    const sync = { generation: epoch, request: new AbortController(), timer: null, wake: null };
    featuredSync = sync;
    const current = () => featuredSync === sync && sync.generation === epoch && state.mode === 'featured' && Boolean(host);
    // The server shares bounded image work across clients. Leaving this view
    // stops its status reads without cancelling another client's preparation.
    void (async () => {
      try {
        while (current() && pendingPages().length) {
          // Poll exact loaded pages serially. A later page must not abandon
          // earlier cards or replace the newest page's pagination cursor.
          for (const saved of pendingPages()) {
            if (!current()) return;
            if (saved.polls >= 600 || Date.now() >= saved.expires) { failFeaturedPage(saved); featuredProgress(); paintQueryView(true); rememberView(); continue; }
            await waitForQuery(sync, 1000);
            if (!current()) return;
            try {
              saved.polls++;
              const result = await api(`featured/sync/${encodeURIComponent(saved.id)}`, undefined, 'GET', sync.request.signal);
              if (!current()) return;
              if (result.syncId !== saved.id) throw new Error('The image information page changed.');
              const signature = JSON.stringify(result);
              saved.result = result;
              if (signature === saved.signature) continue;
              saved.signature = signature;
              const fresh = new Map((result.items || []).map(image => [image.id, image]));
              state.images = state.images.map(image => {
                const next = fresh.get(image.id); if (!next) return image;
                Object.assign(image, next, {previewUrl: image.previewUrl || next.previewUrl}); return image;
              });
              if (result.enrichment?.pending && result.enrichment.status === 'idle') failFeaturedPage(saved);
              featuredProgress(); paintQueryView(true); rememberView();
            } catch (error) {
              if (!current() || error.name === 'AbortError') return;
              failFeaturedPage(saved); featuredProgress(); paintQueryView(true); rememberView();
            }
          }
        }
      } catch (error) {
        if (current() && error.name !== 'AbortError') { state.featuredSyncError = tr('Image information could not be refreshed. Refresh the list to retry.', '이미지 정보를 갱신하지 못했습니다. 목록을 새로고침하면 다시 조회합니다.'); paintQueryView(); }
      } finally { if (featuredSync === sync) featuredSync = null; }
    })();
  }
  function cancelQuery() {
    const query = activeQuery; if (!query) return;
    activeQuery = null; state.queryProgress = null; state.queryInterrupted = true; query.canceled = true;
    query.request.abort(); clearTimeout(query.timer); query.wake?.();
    if (query.jobId) cancelRemoteQuery(query.jobId);
  }
  function waitForQuery(query, delay) {
    return new Promise(resolve => {
      query.wake = resolve;
      query.timer = setTimeout(() => { query.timer = null; query.wake = null; resolve(); }, delay);
    });
  }
  function queryProgressCopy(progress) {
    return {
      title: progress.total ? tr(`Sources ${progress.completed} / ${progress.total}`, `소스 ${progress.completed} / ${progress.total}`) : tr('Preparing image sources…', '이미지 소스 준비 중…'),
      detail: progress.previousImages ? tr('Showing previous results while refreshing.', '기존 결과를 표시하며 갱신합니다.') : tr('Images appear as sources respond. Their order can change until all sources finish.', '응답한 소스부터 이미지를 표시합니다. 모든 소스가 완료될 때까지 순서가 바뀔 수 있습니다.'),
    };
  }
  function queryStatus() {
    const progress = state.queryProgress;
    if (!progress && state.mode === 'featured') {
      if (state.featuredSyncError) return `<p class="notice warning small" role="status">${esc(state.featuredSyncError)}</p>`;
      const info = state.result?.enrichment;
      if (info?.cacheError) return `<p class="notice warning small" role="status">${tr('Image information could not be saved for reuse. Refresh the list to retry.', '이미지 정보를 재사용할 수 있도록 저장하지 못했습니다. 목록을 새로고침하면 다시 시도합니다.')}</p>`;
      if (info?.pending) return `<p class="muted small" role="status">${tr(`Checking image information… ${info.completed} / ${info.total}`, `이미지 정보 확인 중… ${info.completed} / ${info.total}`)}</p>`;
      if (info?.failed) return `<p class="muted small" role="status">${tr('Some image information is unavailable. Refresh the list to retry.', '일부 이미지 정보를 확인하지 못했습니다. 목록을 새로고침하면 다시 조회합니다.')}</p>`;
    }
    if (!progress) return state.busy ? `<p class="muted small" role="status">${state.images.length ? tr('Refreshing in the background…', '기존 결과를 표시하며 갱신 중…') : tr('Loading images…', '이미지 불러오는 중…')}</p>` : '';
    const copy = queryProgressCopy(progress);
    return `<div class="curate-query-progress" role="status"><div><strong data-curate-query-title>${copy.title}</strong><span class="small muted" data-curate-query-description>${copy.detail}</span></div><progress max="${progress.total || 1}" value="${Math.min(progress.completed, progress.total)}" ${progress.total ? '' : 'hidden'} aria-label="${tr('Image source progress', '이미지 소스 진행률')}"></progress>${detailButton(tr('Stop', '중지'), 'cancel-query')}</div>`;
  }
  function syncQueryControls() {
    if (headerNew) headerNew.disabled = state.busy || !contentRatings.configured;
    for (const control of host.querySelectorAll('[data-curate-busy-control]')) {
      const disabled = control.dataset.curateBusyControl === 'true' || actionBusy(control.dataset.curateBusyAction || control.dataset.curate);
      if (control.disabled !== disabled) control.disabled = disabled;
    }
    const fields = host.querySelector('.curate-rule-fields'), disabled = state.busy && !activeQuery;
    for(const select of host.querySelectorAll('.curate-result-order select'))if(select.disabled!==disabled)select.disabled=disabled;
    if (fields && fields.disabled !== disabled) fields.disabled = disabled;
  }
  function paintQueryView(resultsChanged = false) {
    if (!host?.isConnected) return;
    if (!host.querySelectorAll) {
      if (state.image || state.collectionDialog) { const status = host.querySelector('[data-curate-query-detail]'); if (status) status.innerHTML = queryStatus(); return; }
      paint(); return;
    }
    for (const status of host.querySelectorAll('[data-curate-query-status]')) {
      const progress = state.queryProgress;
      if (!progress || !status.querySelector('.curate-query-progress')) { const html = queryStatus(); if (status.innerHTML !== html) status.innerHTML = html; continue; }
      const copy = queryProgressCopy(progress), title = status.querySelector('[data-curate-query-title]'), description = status.querySelector('[data-curate-query-description]'), gauge = status.querySelector('progress');
      if (title.textContent !== copy.title) title.textContent = copy.title;
      if (description.textContent !== copy.detail) description.textContent = copy.detail;
      if (gauge.hidden !== !progress.total) gauge.hidden = !progress.total;
      if (gauge.max !== (progress.total || 1)) gauge.max = progress.total || 1;
      const value = Math.min(progress.completed, progress.total); if (gauge.value !== value) gauge.value = value;
    }
    syncQueryControls();
    if (!resultsChanged || state.image || state.collectionDialog) return;
    const grid = host.querySelector('.curate-image-grid'); if (!grid) return;
    const template = host.ownerDocument.createElement('template'); template.innerHTML = resultsView();
    for (const selector of ['.curate-results-toolbar', '[data-curate-filter-summary]', '[data-curate-result-notes]', '[data-curate-result-tail]']) {
      const current = host.querySelector(selector), next = template.content.querySelector(selector);
      if (current && next && current.innerHTML !== next.innerHTML) current.innerHTML = next.innerHTML;
    }
    // Reuse cards with unchanged content, including decoded thumbnails and focus.
    const cards = new Map([...grid.children].map(card => [card.dataset.value, card]));
    const nextCards = [...template.content.querySelector('.curate-image-grid').children];
    const ids = new Set(nextCards.map(card => card.dataset.value));
    for (const [id, card] of cards) if (!ids.has(id)) card.remove();
    for (const [index, next] of nextCards.entries()) {
      const existing = cards.get(next.dataset.value), card = retainImageCard(existing, next);
      if (existing && card !== existing) existing.replaceWith(card);
      if (grid.children[index] !== card) grid.insertBefore(card, grid.children[index] || null);
    }
  }
  function paintBackground(resultsChanged = false) {
    if (activeQuery || state.image || state.collectionDialog) { paintQueryView(resultsChanged); return; }
    paint();
  }
  function cancelForFilterEdit() {
    if (!activeQuery) return;
    resetRequests(); state.queryInterrupted = false; paintQueryView(true);
  }
  async function task(work, { notifyFailure = false, retryFailedThumbnails = false } = {}) {
    if (state.busy || !contentRatings.configured) return; const generation = epoch; state.busy = true; state.error = ''; state.errorAuth = false; paint({ retryFailedThumbnails });
    try { await work(); } catch (error) { if (generation === epoch && error.name !== 'AbortError') { state.error = error.message; state.errorAuth = needsKey(error); if (notifyFailure) toast(error.message, { kind: 'error' }); } }
    finally { if (generation === epoch) { state.busy = false; paintBackground(); } }
  }
  function putPage(result, more = false, applied = null, preserveScroll = false) {
    if (state.mode === 'collection' && result.collection?.id === state.collection?.id) {
      state.collection = { ...state.collection, ...result.collection };
      state.collections = state.collections.map(item => item.id === result.collection.id ? { ...item, ...result.collection } : item);
    }
    const images = more ? [...state.images, ...(result.items || [])] : result.items || [];
    state.images = [...new Map(images.map(image => [image.id, image])).values()]; state.applied = applied; state.result = result; state.cursor = result.nextCursor;
    if (!more && !preserveScroll) { feedScroll = 0; const scroll = host?.querySelector('[data-curate-scroll="feed"]'); if (scroll) scroll.scrollTop = 0; }
  }
  async function loadPage(more = false, refresh = false, preserveScroll = false) {
    if (!contentRatings.configured || more && !state.cursor) return;
    ratingsReload = false;
    if (state.mode === 'featured') {
      if (!more) stopFeaturedSync(); state.featuredSyncError = '';
      const result = await api('featured/query', { limit: 24, ...(more ? { cursor: state.cursor } : {}), ...(refresh ? { refresh: true } : {}) });
      putPage(result, more, null, preserveScroll); watchFeaturedPage(result, more); rememberView(); return;
    }
    if (state.mode === 'collection') {
      const result = await api(`collections/${state.collection.id}/query`, { limit: 24, ...(more ? { cursor: state.cursor } : {}), ...(refresh ? { refresh: true } : {}) });
      putPage(result, more, null, preserveScroll); rememberView(); return;
    }
    const applied = more ? state.applied : { ...structuredClone(state.feed), request: state.feed.id && !state.dirty ? { feedId: state.feed.id } : { rules: structuredClone(state.feed.rules) } };
    const baseImages = more ? [...state.images] : [], previousImages = state.images.length > 0;
    const query = { generation: epoch, request: new AbortController(), jobId: '', canceled: false, timer: null, wake: null };
    activeQuery = query; state.queryInterrupted = false; state.queryProgress = { completed: 0, total: 0, previousImages: !more && previousImages };
    paintQueryView();
    const current = () => activeQuery === query && !query.canceled && query.generation === epoch;
    let hasAppliedPage = false;
    const applyResult = (result, partial) => {
      // A refresh keeps the previous complete page visible until the new order is
      // settled. For Load more, each snapshot is merged with the original page,
      // never with the preceding poll's provisional snapshot.
      if (partial && previousImages && !more) return false;
      const signature = JSON.stringify([partial, result]);
      if (signature === query.resultSignature) return false;
      query.resultSignature = signature;
      putPage({ ...result, items: [...baseImages, ...(result.items || [])], partial, nextCursor: partial ? null : result.nextCursor }, false, applied, preserveScroll || more || previousImages || hasAppliedPage);
      hasAppliedPage = true;
      return true;
    };
    try {
      let response = await api('query', { ...applied.request, limit: 24, background: true, ...(refresh ? { refresh: true } : {}), ...(more ? { cursor: state.cursor } : {}) }, 'POST', query.request.signal);
      let polls = 0;
      while (true) {
        if (!current()) { if (response.jobId) cancelRemoteQuery(response.jobId); return; }
        if (!response.jobId) { applyResult(response, false); break; } // Older servers and cached fixtures.
        query.jobId = response.jobId;
        state.queryProgress = { completed: Math.max(0, Number(response.progress?.completed) || 0), total: Math.max(0, Number(response.progress?.total) || 0), previousImages: !more && previousImages };
        if (response.status === 'failed') {
          const error = new Error(typeof response.error === 'string' ? response.error : response.error?.message || tr('The feed could not be refreshed. Try again.', '피드를 갱신하지 못했습니다. 다시 시도해 주세요.'));
          error.statusCode = response.errorStatus || response.statusCode; throw error;
        }
        const partial = response.status !== 'done';
        const resultsChanged = response.result ? applyResult(response.result, partial) : false;
        if (!partial) {
          if (!response.result) throw new Error(tr('The feed returned no result. Try again.', '피드 결과를 받지 못했습니다. 다시 시도해 주세요.'));
          break;
        }
        paintBackground(resultsChanged);
        await waitForQuery(query, Math.min(1000, 650 + polls++ * 100));
        if (!current()) return;
        response = await api(`queries/${encodeURIComponent(query.jobId)}`, undefined, 'GET', query.request.signal);
      }
    } catch (error) {
      if (current() && query.jobId) cancelRemoteQuery(query.jobId);
      throw error;
    } finally {
      if (activeQuery === query) { activeQuery = null; state.queryProgress = null; rememberView(); }
    }
  }
  async function cachedPage() {
    const path = state.mode === 'featured' ? 'featured/cache' : state.mode === 'collection' ? `collections/${state.collection.id}/cache` : state.feed.id ? `feeds/${encodeURIComponent(state.feed.id)}/cache` : '';
    if (!path) return false;
    try {
      const data = await api(path); if (!data.result) return false;
      const applied = state.mode !== 'feed' ? null : { ...structuredClone(state.feed), request: { feedId: state.feed.id } };
      putPage(data.result, false, applied, true); paint(); return true;
    } catch (error) { if (error.name === 'AbortError') throw error; return false; }
  }
  async function selectFeed(id) {
    const sameFeed = (state.feed.id || '') === id;
    if (state.mode === 'feed' && sameFeed) { state.libraryOpen = false; paint(); return; }
    const discardDraft = !sameFeed && state.dirty;
    if (discardDraft && !confirm(tr('Discard unsaved changes and switch feeds?', '저장하지 않은 변경사항을 버리고 피드를 변경할까요?'))) return;
    if (state.mode !== 'feed' || !discardDraft) rememberView();
    if (discardDraft) snapshots.delete(`feed:${state.feed.id || 'draft'}`);
    resetRequests(); clearView(); state.mode = 'feed'; state.collection = null; state.libraryOpen = false;
    if (!sameFeed) { state.feed = structuredClone(state.feeds.find(feed => feed.id === id) || blank()); state.dirty = false; state.resources = []; state.resourceQuery = ''; }
    if (!id) state.draftCreated = true;
    persistSelection(); const cached = restoreView(); paint(); restoreFeedScroll();
    await task(async () => { await api('selection', { id: state.feed.id || null }); if (state.feed.id && !state.dirty && !cached) { await cachedPage(); await loadPage(false, false, true); } });
  }
  function restoreFeedScroll() { const scroll = host?.querySelector('[data-curate-scroll="feed"]'); if (scroll) scroll.scrollTop = feedScroll; }
  async function selectFeatured() {
    if (state.mode === 'featured') return;
    rememberView(); resetRequests(); clearView(); state.mode = 'featured'; state.collection = null; state.libraryOpen = false;
    persistSelection(); const cached = restoreView(); paint(); restoreFeedScroll();
    if (cached) { watchFeaturedPage(); paintQueryView(); }
    if (!cached) await task(async () => { await cachedPage(); await loadPage(false, false, true); });
  }
  async function selectCollection(id) {
    const selected = state.collections.find(item => item.id === Number(id)); if (!selected) return;
    if (state.mode === 'collection' && state.collection?.id === selected.id) { state.libraryOpen = false; paint(); return; }
    rememberView(); resetRequests(); clearView(); state.mode = 'collection'; state.collection = selected; state.libraryOpen = false; persistSelection();
    const cached = restoreView(); paint(); restoreFeedScroll();
    if (!cached) await task(async () => { await cachedPage(); await loadPage(false, true, true); });
  }
  async function reloadCollections() {
    try { const data = await api('collections'); state.collections = (data.items || []).filter(item => item.type === 'Image'); state.collectionsError = ''; state.collectionsAuth = false; }
    catch (error) { if (error.name === 'AbortError') throw error; state.collectionsError = error.message; state.collectionsAuth = needsKey(error); }
  }
  async function collectionTask(work) {
    if (state.collectionBusy || !contentRatings.configured) return; const token = ++dialogEpoch; state.collectionBusy = true; state.collectionError = ''; state.collectionAuth = false; paint();
    try { await work(token); } catch (error) { if (token === dialogEpoch && error.name !== 'AbortError') { state.collectionError = error.message; state.collectionAuth = needsKey(error); } }
    finally { if (token === dialogEpoch) { state.collectionBusy = false; paint(); } }
  }
  async function registerCollection(identity) {
    await collectionTask(async token => {
      const item = await api('collections/register', { identity });
      if (item.type !== 'Image') throw new Error(tr('Only image collections can be registered here.', '여기에는 이미지 컬렉션만 등록할 수 있습니다.'));
      snapshots.delete(`collection:${item.id}`);
      await reloadCollections();
      if (state.collectionsError) throw new Error(state.collectionsError);
      if (token !== dialogEpoch) return;
      state.collectionDialog = false; state.collectionBusy = false; dialogEpoch++; await selectCollection(item.id);
    });
  }
  async function searchCollections(more = false) {
    if (more && !state.collectionCursor) return;
    state.collectionSearched = true;
    const applied = { query: state.collectionQuery, sort: state.collectionSort };
    await collectionTask(async token => {
      const data = await api('collections/search', { ...applied, ...(more ? { cursor: state.collectionCursor } : {}) });
      if (token !== dialogEpoch) return;
      const items = (data.items || []).filter(item => item.type === 'Image');
      state.collectionResults = [...new Map((more ? [...state.collectionResults, ...items] : items).map(item => [item.id, item])).values()];
      state.collectionCursor = applied.sort === 'Newest' ? data.nextCursor : null; state.collectionSearched = true; state.collectionSearchApplied = applied;
    });
  }
  function collectionSearchNotice() {
    const applied = state.collectionSearchApplied;
    return applied && (applied.query !== state.collectionQuery || applied.sort !== state.collectionSort) ? tr('Search options changed. Search again to update the results.', '검색 조건이 바뀌었습니다. 다시 검색하면 결과에 적용됩니다.') : '';
  }
  function editCollectionField(key, value) {
    if (state.collectionBusy) return;
    state[key] = value;
    if (key === 'collectionIdentity') return;
    state.collectionCursor = null;
    host?.querySelector('[data-curate="collection-search-more"]')?.remove();
    const notice = host?.querySelector('[data-collection-search-draft]'); if (notice) notice.textContent = collectionSearchNotice();
  }
  async function load() {
    if (!contentRatings.configured) { paint(); return; }
    if (state.libraryLoading) return;
    const generation = epoch; state.libraryLoading = true; paint();
    try { await loadLibrary(); if (generation === epoch) state.libraryError = ''; }
    catch (error) { if (generation === epoch && error.name !== 'AbortError') state.libraryError = error.message; }
    finally { if (generation === epoch) { state.libraryLoading = false; paintBackground(); } }
  }
  async function loadLibrary() {
    if (!contentRatings.configured) { paint(); return; }
    const generation = epoch, entry = homeImageEntry;
    homeImageEntry = null;
    // The provider's catalog is optional enrichment. Local feeds and their cached
    // pages must not wait for this network request before becoming usable.
    void api('catalog').then(catalog => {
      if (generation !== epoch) return;
      state.catalog = catalog;
      const datalist = host?.querySelector('#curate-base-catalog');
      if (datalist) datalist.innerHTML = catalog.baseModels.map(base => `<option value="${esc(base)}"></option>`).join('');
    }).catch(error => { if (generation === epoch && error.name !== 'AbortError') state.catalog = { ...state.catalog, stale: true }; });
    const [feeds] = await Promise.all([api('feeds'), reloadCollections()]);
    if (generation !== epoch) return;
    state.libraryError = '';
    const latest = feeds.items.find(item => item.id === state.feed.id), changed = latest && latest.revision !== state.feed.revision;
    for (const feed of feeds.items) { if (state.feeds.find(item => item.id === feed.id)?.revision !== feed.revision) snapshots.delete(`feed:${feed.id}`); }
    state.feeds = feeds.items;
    if (entry) {
      // Home links address one item on the bounded Featured page. Do not walk
      // pagination or change the user's saved feed/collection preference.
      state.loaded = true; state.mode = 'featured'; state.collection = null; state.editor = false; state.libraryOpen = false;
      clearView(); paint();
      await task(async () => {
        await cachedPage();
        if (generation !== epoch || !host || state.mode !== 'featured') return;
        if (!state.images.some(image => image.id === entry)) await loadPage(false, false, true);
        else { watchFeaturedPage(state.result); rememberView(); }
        if (generation !== epoch || !host || state.mode !== 'featured') return;
        if (state.images.some(image => image.id === entry)) showImage(entry);
        else toast(tr('That image is no longer on the current Featured page.', '현재 피처드 목록에는 해당 이미지가 없습니다.'));
      });
      return;
    }
    if (state.loaded && changed && !state.dirty) { state.feed = structuredClone(latest); state.cursor = null; if (state.mode === 'feed') { paint(); await task(() => loadPage(false, false, true)); return; } }
    if (!state.loaded) {
      let selection = '';
      try { selection = globalThis.localStorage?.getItem('awiw.curate.selection') || ''; } catch {}
      const selected = selection.startsWith('feed:') ? feeds.items.find(feed => feed.id === selection.slice(5)) : null;
      const workingDraft = state.draftCreated && !state.feed.id;
      if (!workingDraft) state.editor = selected ? filterPreference === true : false;
      if (!workingDraft && selected && !state.dirty) { state.feed = structuredClone(selected); state.mode = 'feed'; }
      state.loaded = true;
      const collectionId = selection.startsWith('collection:') ? Number(selection.slice(11)) : 0;
      if (!workingDraft && collectionId && state.collections.some(item => item.id === collectionId)) { paint(); await selectCollection(collectionId); return; }
      paint(); await task(async () => { await cachedPage(); await loadPage(false, false, true); }); return;
    }
    paint(); restoreFeedScroll();
    if (state.mode === 'featured' && !ratingsReload) { watchFeaturedPage(); paintQueryView(); }
    if (ratingsReload || state.mode === 'feed' && (state.queryInterrupted || state.result?.partial) && (!state.applied || JSON.stringify(state.feed.rules) === JSON.stringify(state.applied.rules))) await task(() => loadPage(false, false, true));
  }
  function setContentRatings(prefs) {
    const next = { configured: prefs?.configured === true, mask: Number(prefs?.mask) || 0, revision: Number(prefs?.revision) || 0 };
    if (JSON.stringify(next) === JSON.stringify(contentRatings)) return Promise.resolve();
    contentRatings = next; resetRequests(); clearView(); snapshots.clear(); relations.clear(); creatorPicker.close();
    dialogEpoch++; state.collectionDialog = false; state.collectionBusy = false;
    state.collectionResults = []; state.collectionCursor = null; state.collectionSearchApplied = null; state.collectionSearched = false;
    state.collections = state.collections.map(item => ({ ...item, previewUrl: null }));
    if (state.collection) state.collection = { ...state.collection, previewUrl: null };
    state.resources = []; state.creators = []; ratingsReload = state.loaded || Boolean(host);
    paint();
    if (!host || !next.configured) return Promise.resolve();
    // Keep the active feed's unsaved rules; only results and remote identities
    // belong to the old content-rating revision.
    if (!state.loaded) return load().catch(error => { if (error.name !== 'AbortError') { state.error = error.message; paint(); } });
    return task(async () => { await reloadCollections(); await loadPage(false, false, true); });
  }
  function unmount() { headerNew?.remove();headerNew=null; homeImageEntry = null; state.collectionOrderDraft = null; state.collectionOrderBase = null; state.collectionOrderError = ''; cancelQuery(); stopFeaturedSync(); creatorPicker.destroy(); if (host) rememberView(); epoch++; detailEpoch++; dialogEpoch++; state.collectionDialog = false; state.collectionBusy = false; state.libraryLoading = false; controller?.abort(); requests?.abort(); region.dispose(); const dialog = host?.querySelector('dialog'); dialog?.close(); host = null; state.image = null; state.original=false; state.busy = false; globalThis.document?.body?.classList?.remove('civitai-curate-page', 'civitai-workbench-page'); }
  function mount(element) {
    unmount(); host = element; controller = new AbortController(); requests = new AbortController(); globalThis.document?.body?.classList?.add('civitai-curate-page', 'civitai-workbench-page'); region.mount(host, { signal: controller.signal }); const options = { signal: controller.signal };const header=host.ownerDocument?.getElementById?.('section-navigation');if(header){headerNew=host.ownerDocument.createElement('button');headerNew.type='button';headerNew.className='button civitai-curate-new';headerNew.dataset.curate='new';headerNew.innerHTML=icon('plus')+'<span>'+tr('New feed','새 피드')+'</span>';header.append(headerNew);}
    const location = host.ownerDocument?.defaultView?.location;
    if (location?.hash.split('?')[0] === '#civitai/curate') {
      const query = new URLSearchParams(location.hash.split('?')[1] || ''), image = query.get('image');
      if (/^[1-9][0-9]{0,14}$/.test(image || '') && Number.isSafeInteger(Number(image))) {
        homeImageEntry = Number(image);
        query.delete('image');
        const window = host.ownerDocument.defaultView;
        window.history.replaceState(window.history.state, '', location.pathname + location.search + '#civitai/curate' + (query.size ? '?' + query : ''));
      }
    }
    host.addEventListener('input', event => {
      const collectionKey = event.target.dataset.curateCollectionField; if (collectionKey) { editCollectionField(collectionKey, event.target.type === 'checkbox' ? event.target.checked : event.target.value); return; }
      if (event.target.matches?.('[data-curate-creator-query]')) { cancelForFilterEdit(); state.creatorQuery = event.target.value; return; }
      const key = event.target.dataset.curateField; if (!key || state.busy && !activeQuery || state.mode !== 'feed') return;
      cancelForFilterEdit();
      const value = event.target.value;
      if (key === 'name') state.feed.name = value;
      else if (['includeTerms', 'excludeTerms'].includes(key)) state.feed.rules[key] = split(value);
      else state.feed.rules[key] = value;
      dirty();
    }, options);
    host.addEventListener('change', event => {
      if (event.target.dataset.curateCollectionField) { editCollectionField(event.target.dataset.curateCollectionField, event.target.type === 'checkbox' ? event.target.checked : event.target.value); return; }
      if (event.target.matches('[data-curate-feed]')) void selectFeed(event.target.value);
    }, options);
    host.addEventListener('submit', event => {
      const form = event.target.closest('[data-curate-form]'); if (!form) return; event.preventDefault(); const values = Object.fromEntries(new FormData(form));
      if (form.dataset.curateForm === 'collection-register') { if (state.collectionBusy) return; state.collectionIdentity = values.identity; void registerCollection(values.identity); return; }
      if (form.dataset.curateForm === 'collection-search') { if (state.collectionBusy) return; state.collectionQuery = values.query; state.collectionSort = values.sort; void searchCollections(); return; }
      cancelForFilterEdit();
      if (state.busy) return;
      if (form.dataset.curateForm === 'base') { const base = values.base.trim(); if (base && !state.feed.rules.baseModels.includes(base)) { state.feed.rules.baseModels.push(base); dirty(); } paint(); }
      else if(form.dataset.curateForm==='creator'){state.creatorQuery=values.query;task(async()=>{state.creators=(await api('creators',{query:values.query})).items;if(!state.creators.length)toast(tr('No matching creator found.','일치하는 제작자가 없습니다.'));});}
      else { state.resourceQuery = values.identity; task(async () => { state.resources = (await api('resource', { identity: values.identity })).items; }); }
    }, options);
    const handleClick = event => {
      const target = event.target.closest('[data-curate]'); if (!target) return; const { curate: action, value } = target.dataset;
      if (action === 'content-ratings') { openContentRatings(); return; }
      if (!contentRatings.configured) return;
      if (action === 'retry-library') { if (!state.busy) void load(); return; }
      if (action === 'remove-creator' || action === 'add-creator') {
        if (state.busy && !activeQuery || state.mode !== 'feed' || target.disabled) return;
        cancelForFilterEdit();
        const index = Number(value); if (!Number.isInteger(index) || index < 0) return;
        if (action === 'remove-creator') {
          if (!state.feed.rules.creators[index]) return;
          state.feed.rules.creators.splice(index, 1);
        } else {
          const creator = state.creators[index];
          if (!creator || creatorSelected(creator)) return;
          state.feed.rules.creators.push({ ...creator });
        }
        dirty(); paint();
        const next = action === 'remove-creator' ? host?.querySelector(`[data-curate="remove-creator"][data-value="${Math.min(index, state.feed.rules.creators.length - 1)}"]`) : null;
        (next || host?.querySelector('[data-curate-creator-query]'))?.focus?.({ preventScroll: true });
        return;
      }
      if (action === 'cancel-query') { resetRequests(); paintQueryView(true); if (state.image && state.relationBusy) void loadRelations(); return; }
      if (action === 'creator-feed') { creatorPicker.open(state.image?.username, target); return; }
      if (action === 'view' && ['large', 'small'].includes(value)) { state.view = value; try { globalThis.localStorage?.setItem('awiw.curate.view', value); } catch {} paint({preserveInput:true}); return; }
      if (action === 'library') { setFiltersVisible(false); region.setCollapsed(false); state.libraryOpen = false; paint(); return; }
      if (action === 'edit-collection-order') {
        if (state.busy || state.collections.length < 2) return;
        state.collectionOrderBase = state.collections.map(item => item.id); state.collectionOrderDraft = [...state.collectionOrderBase]; state.collectionOrderError = ''; paint();
        host?.querySelector('[data-curate="save-collection-order"]')?.focus?.({ preventScroll: true }); return;
      }
      if (action === 'cancel-collection-order') {
        if (state.busy) return;
        state.collectionOrderDraft = null; state.collectionOrderBase = null; state.collectionOrderError = ''; paint();
        host?.querySelector('[data-curate="edit-collection-order"]')?.focus?.({ preventScroll: true }); return;
      }
      if (action === 'move-collection-up' || action === 'move-collection-down') {
        if (state.busy || !state.collectionOrderDraft) return;
        const order = state.collectionOrderDraft, index = order.indexOf(Number(value)), next = index + (action === 'move-collection-up' ? -1 : 1);
        if (index < 0 || next < 0 || next >= order.length) return;
        [order[index], order[next]] = [order[next], order[index]]; paint();
        const control = host?.querySelector(`[data-curate="${action}"][data-value="${Number(value)}"]`);
        (control?.disabled ? host?.querySelector(`[data-curate="select-collection"][data-value="${Number(value)}"]`) : control)?.focus?.({ preventScroll: true }); return;
      }
      if (action === 'featured') { void selectFeatured(); return; }
      if (action === 'select-feed') { void selectFeed(value); return; }
      if (action === 'select-collection') { void selectCollection(value); return; }
      if (action === 'key-settings') { state.collectionDialog = false; navigate('settings', 'civitai'); return; }
      if (action === 'add-collection') { state.collectionDialog = true; state.collectionError = ''; state.collectionAuth = false; state.libraryOpen = false; state.original = false; paint(); return; }
      if (action === 'close-collection-dialog') { state.collectionDialog = false; dialogEpoch++; state.collectionBusy = false; paint(); return; }
      if (action === 'register-collection') { void registerCollection(value); return; }
      if (action === 'collection-search-more') { void searchCollections(true); return; }
      if(action==='close-filters'){setFiltersVisible(false);paint({preserveInput:true});return;}
      if(action==='back-preview'){state.fullDetail=false;paint({preserveInput:true});return;}
      if(action==='editor'||action==='show-filters'){if(state.mode!=='feed')return;setFiltersVisible(true);state.fullDetail=false;paint();const dialog=host?.querySelector('.curate-filters-dialog');dialog?.querySelector(value==='creators'?'[data-curate-creator-query]':value==='resources'?'[name=identity]':value==='baseModels'?'[name=base]':'input')?.focus?.();return;}
      if(action==='image'){showImage(value);return;}
      if(action==='full-detail'&&state.image){state.fullDetail=true;paint({preserveInput:true});return;}
      if(action==='retry-image'){if(state.mode==='featured'&&state.image)void loadFeaturedImage(state.image);return;}
      if(action==='retry-resources'){void loadRelations(true);return;}
      if(action==='previous-image'||action==='next-image'){const index=state.images.findIndex(image=>image.id===state.image?.id)+(action==='previous-image'?-1:1);if(state.images[index])showImage(state.images[index].id,{fullDetail:state.fullDetail});return;}
      if(action==='original'||action==='close-original'){state.original=action==='original';paint({preserveInput:true});return;}
      if(action==='copy-prompt'){void(async()=>{try{await navigator.clipboard.writeText(state.image.prompt);toast(tr('Prompt copied.','프롬프트를 복사했습니다.'),{kind:'success'});}catch{toast(tr('Could not copy the prompt. Select the text and copy it manually.','프롬프트를 복사하지 못했습니다. 텍스트를 선택해 직접 복사하세요.'),{kind:'error'});}})();return;}
      if (action === 'close-image') { closeImage(); return; }
      if (action === 'prompt') { openPrompt({ positive: state.image.prompt, negative: state.image.negativePrompt, source: `Civitai image ${state.image.id}` }); return; }
      if (action === 'local-model') { openModel(value); return; }
      if (action === 'resource-search') { const index=Number(value),remote=state.relations[index]?.remote;
        const resource=state.image.resources[index],query=resourceIdentity(remote?.versionId?{versionId:remote.versionId}:resource)||(resource?.name||'');
        if(query)openSearch(!remote&&!resource?.modelId&&!resource?.versionId&&resource?.name?resource.name:query); return; }
      if (queryEditActions.has(action)) cancelForFilterEdit();
      const actionEpoch = epoch;
      task(async () => {
        if (action === 'new') { if(state.dirty&&!confirm(tr('Discard unsaved changes?','저장하지 않은 변경사항을 버릴까요?')))return;if(state.dirty)snapshots.delete(`feed:${state.feed.id || 'draft'}`);snapshots.delete('feed:draft');state.mode='feed';state.draftCreated=true;state.collection=null;state.libraryOpen=false;state.feed = blank();persistSelection();state.images = []; state.result = null; state.cursor = null; state.applied = null; state.resources = []; state.resourceQuery = ''; state.creators=[];state.creatorQuery='';state.image=null;setFiltersVisible(true);state.dirty = false;await api('selection',{id:null}); }
        else if (action === 'restore') { const saved = state.feeds.find(feed => feed.id === state.feed.id); if (saved) { state.feed = structuredClone(saved); state.dirty = false; state.cursor = null; await loadPage(); } }
        else if (action === 'load' || action === 'more') { setFiltersVisible(false);if(state.image)closeImage();await loadPage(action === 'more', action === 'load'); }
        else if (action === 'save') { if(!state.feed.name.trim()){setFiltersVisible(true);paint();host?.querySelector('[data-curate-field=name]')?.focus();return;}setFiltersVisible(false);const previousId = state.feed.id, saved = await api('feeds', state.feed); if (!host || actionEpoch !== epoch) return; state.feed = saved; if(previousId !== state.feed.id)snapshots.delete(`feed:${previousId || 'draft'}`); persistSelection(); state.feeds = (await api('feeds')).items; state.dirty = false; state.cursor = null;await api('selection',{id:state.feed.id});await loadPage(); if (host && actionEpoch === epoch) toast(tr('Feed saved.', '피드를 저장했습니다.'), { kind: 'success' }); }
        else if (action === 'delete' && confirm(tr('Delete this saved feed?', '이 저장된 피드를 삭제할까요?'))) { await api('feeds/' + state.feed.id, {}, 'DELETE'); snapshots.delete(`feed:${state.feed.id}`); clearView(); state.feed = blank(); state.dirty = false; state.draftCreated = false; state.mode = 'featured'; state.editor = false; persistSelection(); state.feeds = (await api('feeds')).items; if (!restoreView()) await loadPage(); }
        else if (action === 'favorite') { const feed = state.feeds.find(item => item.id === value); if (!feed) return; const updated = await api(`feeds/${encodeURIComponent(value)}/favorite`, { favorite: !feed.favorite }); state.feeds = state.feeds.map(item => item.id === value ? updated : item); if (state.feed.id === value) state.feed.favorite = updated.favorite; }
        else if (action === 'save-collection-order' && state.collectionOrderDraft) {
          state.collectionOrderError = '';
          try {
            const result = await api('collections/order', { collectionIds: [...state.collectionOrderDraft], expectedOrder: [...state.collectionOrderBase] });
            state.collections = result.items; state.collectionOrderDraft = null; state.collectionOrderBase = null;
          } catch (error) { if (error.name !== 'AbortError') state.collectionOrderError = error.message; }
        }
        else if (action === 'reload-collections') { await reloadCollections(); }
        else if (action === 'remove-collection' && state.collection && confirm(tr('Remove this registration? The Civitai collection and its images will stay unchanged.', '등록을 해제할까요? Civitai 컬렉션과 이미지 원본은 그대로 유지됩니다.'))) { const id = state.collection.id; await api(`collections/${id}`, {}, 'DELETE'); state.collections = state.collections.filter(item => item.id !== id); snapshots.delete(`collection:${id}`); clearView(); state.mode = 'featured'; state.collection = null; persistSelection(); if (!restoreView()) await loadPage(); }
        else if (action === 'remove-resource') { state.feed.rules.resources.splice(Number(value), 1); dirty(); }
        else if (action === 'remove-base') { state.feed.rules.baseModels.splice(Number(value), 1); dirty(); }
        else if (action === 'add-model' || action === 'add-version') { const [mi, vi] = value.split(':').map(Number), model = state.resources[mi], version = action === 'add-version' ? model.versions[vi] : null; const resource = { kind: version ? 'version' : 'model', modelId: model.modelId, modelVersionId: version?.modelVersionId || 0, name: model.name || '', versionName: version?.versionName || '', type: model.type || '', creator: model.creator || '' }; if (!state.feed.rules.resources.some(item => item.kind === resource.kind && (version ? item.modelVersionId === resource.modelVersionId : item.modelId === resource.modelId))) state.feed.rules.resources.push(resource); dirty(); }
      }, { notifyFailure: action === 'save', retryFailedThumbnails: action === 'load' }).then(() => {
        if (!host || actionEpoch !== epoch || action !== 'save-collection-order') return;
        host.querySelector(`[data-curate="${state.collectionOrderDraft ? 'save-collection-order' : 'edit-collection-order'}"]`)?.focus?.({ preventScroll: true });
      });
    };
    host.addEventListener('click',handleClick,options);headerNew?.addEventListener('click',handleClick,options);
    host.addEventListener('keydown',event=>{if(event.defaultPrevented||event.target?.closest?.('[data-civitai-region-resize]')||state.collectionDialog||state.editor||creatorPicker.isOpen())return;if(state.libraryOpen&&event.key==='Escape'){event.preventDefault();state.libraryOpen=false;paint();return;}if(!state.image||event.target?.matches?.('input,textarea,select,[contenteditable]'))return;if(event.key==='Escape'){event.preventDefault();if(state.original){state.original=false;paint();}else closeImage();}if(event.key==='ArrowLeft'||event.key==='ArrowRight'){const index=state.images.findIndex(image=>image.id===state.image.id)+(event.key==='ArrowLeft'?-1:1);if(state.images[index]){event.preventDefault();showImage(state.images[index].id,{fullDetail:state.fullDetail});}}},options);
    const mountedEpoch = epoch; load().catch(error => { if (mountedEpoch === epoch && error.name !== 'AbortError') { state.error = error.message; paint(); } });
  }
  return { render, mount, unmount, setContentRatings };
}
