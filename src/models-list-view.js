import { FAMILY_ORDER } from './model-families.js';
import { isSourceRunning, renderAssetProgress } from './asset-progress.js';
import { renderAssetViewSwitch } from './asset-library-controls.js';
import { renderAssetNavigationActions } from './asset-navigation-panel.js';
import { buildModelsFolderTree, modelFolderContext, modelFolderTreeKey } from './models-folder-tree.js';
import { isModelPackage, canManageModelFile, canSelectModelFile } from './model-package-view.js';

// Loading, paging, selection changes and DOM patching remain in models.js.
export function createModelsListView({
  state, presentation, icon, selectionAvailable, selectionMissing=()=>false, failureButton, localSummary, syncSummary, navigation, folderSort,
}) {
  const {
    esc, tr, text, locale, ct, button, option, alert, formatBytes,
    itemStatus, remotePreviewLabel, coverMedia, preview, modelTitle, formatDate,
    familyLabel, familyName, familyBadgeLabel, browseGroup, cardSubtitle, itemWarning, groupLabel, purposeLabel,
  } = presentation;

  function selectionBar() {
    const count = state.selectedIds.size;
    return `<div class="model-selection-bar" ${state.selectionMode ? '' : 'hidden'}>
      <strong>${count} ${ct('selected', '개 선택됨')}</strong>
      ${button(ct('Select loaded', '불러온 항목 선택'), 'select-loaded')}
      ${button(ct('Clear selection', '선택 해제'), 'clear-selection', '', '', !count)}
      <span class="model-selection-spacer"></span>
      ${button(ct('Move…', '이동…'), 'batch-move', '', '', !selectionAvailable())}
      ${button(ct('Delete…', '삭제…'), 'batch-delete', '', 'asset-delete-danger', !selectionAvailable())}
      ${selectionMissing()?button(ct('Remove missing records…','없는 파일의 기록 삭제…'),'batch-remove-records','','asset-delete-danger'):''}
    </div>`;
  }

  function classificationGroup(group) {
    const bases = (FAMILY_ORDER[group.id] || [])
      .filter(family => family !== 'OTHER')
      .map(family => ({
        family,
        count: state.facets.familyGroups.find(item => item.group === group.id && item.family === family)?.count || 0,
      }));
    const expanded = !state.collapsedGroups.has(group.id);
    const children = expanded && bases.length ? `<div class="model-base-children">${bases.map(base => `
      <button type="button" data-asset-navigation-item data-m-base="${esc(base.family)}" data-m-base-group="${esc(group.id)}"
        title="${esc(familyName(base.family))}" aria-pressed="${state.group === group.id && state.base === base.family}"
        ${base.count ? '' : 'disabled'}><strong>${esc(base.family)}</strong><span>${Number(base.count)}</span></button>`).join('')}
    </div>` : '';
    const disclosure = bases.length ? `<button type="button" class="model-scope-disclosure" data-m-action="toggle-group" data-value="${esc(group.id)}" aria-expanded="${expanded}"
        aria-label="${text(expanded ? 'collapseGroup' : 'expandGroup', { name: groupLabel(group.id, group.label) })}">${icon(expanded ? 'chevron-down' : 'chevron-right')}</button>`
      : '<span class="model-scope-disclosure-spacer" aria-hidden="true"></span>';
    return `<section class="model-scope-group"><div class="model-scope-type">${disclosure}
      <button type="button" data-asset-navigation-item data-m-group="${esc(group.id)}" aria-pressed="${state.group === group.id && state.base === 'all'}"><strong>${esc(groupLabel(group.id, group.label))}</strong><span>${Number(group.count || 0)}</span>
      </button></div>${children}</section>`;
  }

  function scopeRail() {
    // These counts describe the whole library, including entries hidden from its default list.
    const facetGroups = state.facets.familyGroups.length
      ? state.facets.familyGroups : state.facets.groups.filter(group => group.id !== 'all');
    const allCount = Number.isInteger(state.facets.total)
      ? state.facets.total : facetGroups.reduce((count, group) => count + Number(group.count || 0), 0);
    const purposes = state.facets.purposes || [];
    const purposeButton = purpose => `<button type="button" data-asset-navigation-item data-m-purpose="${esc(purpose.id)}" aria-pressed="${state.purpose === purpose.id}"><strong>${esc(purposeLabel(purpose.id, purpose.label))}</strong><span>${Number(purpose.count || 0)}</span></button>`;
    const purposeRows = purposes.filter(purpose => !['all', 'local-ai', 'unknown'].includes(purpose.id)).map(purposeButton).join('');
    const localAi = purposes.find(purpose => purpose.id === 'local-ai');
    const localAiRow = localAi ? `<div class="model-local-ai-navigation"><div class="model-scope-type"><span class="model-scope-disclosure-spacer" aria-hidden="true"></span>${purposeButton(localAi)}</div></div>` : '';
    const typeRows = `<section class="model-type-classification" aria-label="${ct('Model type', '모델 종류')}"><h3 class="rail-section-title">${ct('Model type', '모델 종류')}</h3><button type="button" data-asset-navigation-item data-m-group="all" aria-pressed="${state.group === 'all' && state.base === 'all' && state.purpose !== 'local-ai'}"><strong>${ct('All types', '모든 종류')}</strong><span>${allCount}</span></button>${state.facets.groups.filter(group => group.id !== 'all').map(classificationGroup).join('')}${localAiRow}</section>`;
    const libraryCount = Number.isInteger(state.facets.libraryTotal) ? state.facets.libraryTotal : allCount;
    const rows = state.scope === 'classification'
      ? `<button type="button" class="model-all-scope" data-asset-navigation-item data-m-purpose="all" aria-pressed="${(!state.purpose || state.purpose === 'all') && state.group === 'all' && state.base === 'all'}"><strong>${text('allModels')}</strong><span>${libraryCount}</span></button>${purposeRows}${typeRows}`
      : folderNavigation();
    return `<div class="segmented">
      <button type="button" data-m-scope="classification" aria-pressed="${state.scope === 'classification'}">${text('classification')}</button>
      <button type="button" data-m-scope="folders" aria-pressed="${state.scope === 'folders'}">${text('folders')}</button>
    </div>${state.scope === 'folders' ? folderSort.render({ escapeHtml: esc }) : ''}<div class="scope-options model-scope-options">${rows}</div>${state.scope==='classification'?`<section class="model-inline-folders"><h3 class="rail-section-title">${text('folders')}</h3>${folderSort.render({escapeHtml:esc})}${folderNavigation()}</section>`:''}
    <p class="rail-footnote">${text(state.scope === 'classification' && state.group === 'other' ? 'otherCategoryHint' : state.scope === 'classification' && state.group === 'auxiliary' ? 'auxiliaryCategoryHint' : 'libraryHint')}</p>`;
  }

  function folderBranch(node, depth = 0) {
    const key = modelFolderTreeKey(node.sourceId, node.path), expanded = state.expandedModelFolders.has(key), hasChildren = node.children.length > 0;
    const selected = state.sourceId === node.sourceId && state.folder === node.path;
    const source = state.sources.find(item => item.id === node.sourceId);
    const moveTarget = source?.readOnly || source?.managed ? '' : `data-asset-move-source="${esc(node.sourceId)}" data-asset-move-path="${esc(node.path)}"`;
    const childrenId = 'model-folder-children-' + encodeURIComponent(key);
    return `<li data-model-folder-node="${esc(key)}"><div class="model-folder-line" style="--folder-depth:${depth}">${hasChildren ? `<button type="button" class="model-folder-toggle model-scope-disclosure" data-m-action="toggle-model-folder" data-value="${esc(key)}" aria-expanded="${expanded}" aria-controls="${childrenId}" aria-label="${text(expanded ? 'collapseFolder' : 'expandFolder', { path: node.fullPath })}">${icon(expanded ? 'chevron-down' : 'chevron-right')}</button>` : '<span class="model-folder-toggle-spacer" aria-hidden="true"></span>'}<button type="button" class="model-folder-select" data-asset-navigation-item ${depth ? `data-m-folder-select="${esc(key)}"` : `data-m-source="${esc(node.sourceId)}"`} ${moveTarget} aria-pressed="${selected}" title="${esc(node.fullPath)}">${icon('folder')}<span class="model-folder-name">${esc(node.name)}</span><small>${node.count.toLocaleString(locale())}</small></button></div>${hasChildren ? `<ul id="${childrenId}"${expanded ? '' : ' hidden'}>${expanded ? node.children.map(child => folderBranch(child, depth + 1)).join('') : ''}</ul>` : ''}</li>`;
  }

  function folderNavigation() {
    const drives = buildModelsFolderTree(state.sources, state.facets.folders, locale(), folderSort.value);
    const total = drives.reduce((count, drive) => count + drive.count, 0);
    return `<button type="button" class="model-all-scope" data-asset-navigation-item data-m-source="all" aria-pressed="${state.sourceId === 'all'}"><strong>${text('allFolders')}</strong><span>${total.toLocaleString(locale())}</span></button><ul class="model-folder-drives" aria-label="${text('folders')}">${drives.map(drive => {
      const expanded = !state.collapsedDrives.has(drive.id), name = drive.name || tr('otherLocations'), id = 'model-drive-' + encodeURIComponent(drive.id);
      return `<li data-model-drive="${esc(drive.id)}"><button type="button" class="model-drive-toggle" data-m-action="toggle-drive" data-value="${esc(drive.id)}" aria-expanded="${expanded}" aria-controls="${id}" aria-label="${text(expanded ? 'collapseDrive' : 'expandDrive', { name })}">${icon(expanded ? 'chevron-down' : 'chevron-right')}<span>${esc(name)}</span><small>${drive.count.toLocaleString(locale())}</small></button><ul class="model-folder-tree" id="${id}"${expanded ? '' : ' hidden'}>${expanded ? drive.children.map(node => folderBranch(node)).join('') : ''}</ul></li>`;
    }).join('')}</ul>`;
  }

  function badges(item) {
    if (isModelPackage(item)) {
      const pkg = item.package || {};
      const status = !pkg.modelReady ? ct('Model files needed', '모델 파일 필요') : !pkg.runtimeReady ? ct('Runtime needed', '실행 환경 필요') : ct('Ready to use', '사용 준비됨');
      return `<div class="model-overlay-top"><span class="model-badge model-kind-badge">${ct('PACKAGE', '패키지')}</span><span class="model-badge model-base-badge">${esc((item.purposes || []).map(value => purposeLabel(value)).join(' · '))}</span></div><div class="model-overlay-bottom"><span class="model-badge ${pkg.modelReady && pkg.runtimeReady ? '' : 'model-warning-badge'}">${esc(status)}</span></div>`;
    }
    const warning = itemWarning(item) ? `<div class="model-overlay-bottom">
      <span class="model-badge model-warning-badge">${esc(itemStatus(item))}</span></div>` : '';
    const provider = item.remotePreview && !item.hasPreview
      ? `<span class="model-badge model-civitai-badge">${esc(remotePreviewLabel(item))}</span>` : '';
    return `<div class="model-overlay-top">
      <span class="model-badge model-kind-badge${browseGroup(item) === 'auxiliary' ? ' model-auxiliary-badge' : ''}">${esc(groupLabel(browseGroup(item)))}</span>
      <span class="model-badge model-base-badge" title="${esc(familyBadgeLabel(item) === familyLabel(item) ? familyName(familyLabel(item)) : familyBadgeLabel(item))}">${esc(familyBadgeLabel(item))}</span>
    </div>${warning}${provider}`;
  }

  function card(item) {
    const title = modelTitle(item), subtitle = isModelPackage(item) ? ct('Model package', '모델 패키지') + ' · ' + formatBytes(item.sizeBytes) : cardSubtitle(item);
    const selected = state.selectedIds.has(item.id),quickSelected=state.quickView&&state.selected===item.id;
    const selection = state.selectionMode && canSelectModelFile(item) ? `<label class="model-select-box">
      <input type="checkbox" data-m-select-item="${esc(item.id)}" aria-label="${ct('Select', '선택')} ${esc(title)}" ${selected ? 'checked' : ''}>
    </label>` : '';
    return `<article class="asset-card model-library-card ${selected ? 'batch-selected' : ''}${quickSelected?' quick-selected':''}"
      draggable="${canManageModelFile(item) && item.availability === 'available'}" data-model-card="${esc(item.id)}" data-studio-kind="${esc(String(item.kind || 'other').trim().toLowerCase())}"${isModelPackage(item) ? ' data-model-package' : ''}>
      ${selection}<button type="button" class="asset-cover" data-video-hover data-m-select="${esc(item.id)}"
        aria-label="${text('detailsLabel', { name: title })}${coverMedia(item) ? ' · ' + text('videoHoverHint') : ''}">
        ${preview(item)}${badges(item)}<span class="selection-indicator">${icon('check')}</span></button>
      <div class="asset-card-details">
        <button type="button" class="asset-name" data-m-select="${esc(item.id)}" title="${esc(title)}">${esc(title)}</button>
        <div class="model-card-subtitle" title="${esc(subtitle)}">${esc(subtitle)}</div>
      </div></article>`;
  }

  const viewFiltered = () => Boolean(state.query || state.purpose !== 'all' || state.group !== 'all'
    || state.sourceId !== 'all' || state.folder || state.status !== 'all' || state.metadata !== 'all' || state.base !== 'all');

  function cards() {
    if (state.listLoading && !state.items.length) {
      return `<div class="empty-state" role="status">${icon('rotate-ccw')}<h2>${text('loadingModels')}</h2></div>`;
    }
    if ((state.listError || state.sourceError) && !state.items.length) {
      return `<div class="empty-state">${icon('box')}<h2>${text('failedModels')}</h2>
        <p>${esc(state.listError || state.sourceError)}</p>${button(tr('retry'), 'refresh')}</div>`;
    }
    if (!state.items.length) {
      const hiddenGroups = ['auxiliary', 'other'].flatMap(id => {
        const group = state.facets.groups.find(value => value.id === id && Number(value.count) > 0);
        return group ? [group] : [];
      });
      const creativeOnlyEmpty = state.scope === 'classification' && state.group === 'all' && hiddenGroups.length
        && !state.query && state.status === 'all' && state.metadata === 'all' && state.base === 'all' && state.sourceId === 'all' && !state.folder;
      if (creativeOnlyEmpty) return `<div class="empty-state">${icon('box')}<h2>${text('noCreativeModels')}</h2><p>${text('noCreativeModelsHint')}</p><div class="model-empty-actions">${hiddenGroups.map(group => `<button type="button" class="button" data-m-group="${esc(group.id)}">${esc(groupLabel(group.id, group.label))}</button>`).join('')}</div></div>`;
      const filtered = viewFiltered();
      const scanning = state.sources.some(isSourceRunning);
      return `<div class="empty-state">${icon(scanning ? 'rotate-ccw' : 'search')}
        <h2>${text(filtered ? 'noMatches' : scanning ? 'scanningTitle' : 'emptyModels')}</h2>
        <p>${text(filtered ? 'noMatchesHint' : scanning ? 'scanningHint' : 'emptyModelsHint')}</p>
        <div class="model-empty-actions">${button(tr(filtered ? 'resetFilters' : 'manageFolders'), filtered ? 'reset-filters' : 'manage')}
        ${filtered ? '' : button(tr(scanning ? 'exploreComposer' : 'registerLater'), 'open-composer')}</div>
        ${filtered || scanning ? '' : `<p class="small muted">${text('registerLaterHelp')}</p>`}</div>`;
    }
    return state.items.map(card).join('');
  }

  function navigationActions() {
    return renderAssetNavigationActions({
      primary: button(icon('folder') + text('manageFolders'), 'manage'),
      attributes: 'data-model-navigation-tools',
      tools: `
        ${button(icon('rotate-ccw') + text('refresh'), 'refresh', '', 'subtle', state.sourceLoading)}
        ${button(tr('folderCivitaiSync'), 'manage-civitai', '', '', !state.sources.length)}
        <a class="button" href="#activity/all?domain=assets&amp;scope=model-files">${ct('Activity history', '활동 기록')}</a>
        ${button(ct('Recovery', '복구함'), 'file-recovery')}
      `,
    });
  }

  function scopeNavigation() {
    return navigation.render({
      id: 'models-navigation', label: ct('Browse models', '모델 탐색'),
      content: scopeRail(), actions: navigationActions(), className: 'scope-rail', icon, escapeHtml: esc,
    });
  }

  function sourceStatus() {
    const failed = state.sources.filter(source => source.status === 'error');
    const stale = failed.length ? `<div class="model-notice error" role="status">
      <strong>${text('scanFailed', { names: failed.map(source => source.name || source.path).join(', ') })}</strong>
      <p>${text('scanFailedHint')}</p>${button(tr('folderStatus'), 'manage', '', 'small-button')}</div>` : '';
    const progress = renderAssetProgress(state.sources, {
      actions: button(tr('folderStatus'), 'manage', '', 'small-button') + failureButton(),
      localDismissed: localSummary.isDismissed(state.sources),
      dismissLocalAction: button(tr('closeSyncSummary'), 'dismiss-local-summary', '', 'small-button subtle', false, tr('closeLocalSummaryLabel')),
      remoteDismissed: syncSummary.isDismissed(state.sources),
      dismissRemoteAction: button(tr('closeSyncSummary'), 'dismiss-civitai-summary', '', 'small-button subtle', false, tr('closeSyncSummaryLabel')),
    });
    const backgroundHelp = state.sources.some(isSourceRunning) ? `<div class="model-registration-help"><p>${text('backgroundNavigationHelp')}</p>${button(tr('viewTasks'), 'open-tasks', '', 'small-button')}</div>` : '';
    return `<div class="model-source-status">${alert(state.sourceError)}${stale}${progress}${backgroundHelp}</div>`;
  }

  function filters() {
    const statuses = state.facets.statuses.filter(status => status.id !== 'all')
      .map(status => option(status.id, `${tr(status.id)} (${status.count})`, state.status)).join('');
    return `<div class="asset-filter-row asset-library-filters">
      <label><span class="asset-control-label">${text('status')}</span><select data-m-filter="status" aria-label="${text('status')}">${option('all', tr('allStatuses'), state.status)}${statuses}</select></label>
      <label><span class="asset-control-label">${text('civitaiMetadata')}</span><select data-m-filter="metadata" aria-label="${text('civitaiMetadata')}">
        ${option('all', tr('allMetadata'), state.metadata)}${option('synced', tr('withMetadata'), state.metadata)}
        ${option('missing', tr('withoutMetadata'), state.metadata)}</select></label>
      <label><span class="asset-control-label">${text('sort')}</span><select data-m-filter="sort" aria-label="${text('sort')}">
        ${option('recent', tr('recent'), state.sort)}${option('name', tr('nameSort'), state.sort)}</select></label>
    </div>`;
  }

  function listToolbar() {
    const views = renderAssetViewSwitch({
      options: [['small', 'grid-2x2', 'smallView'], ['large', 'image', 'largeView']]
        .map(([value, glyph, label]) => ({ value, glyph, label: tr(label) })),
      value: state.view, dataAttribute: 'data-m-view', label: ct('View options', '보기 방식'),
      icon, escapeHtml: esc, className: 'view-switch model-view-switch',
    });
    return `<div class="library-tools asset-library-toolbar">
      <label class="search-field">${icon('search')}<input type="search" data-m-field="query"
        aria-label="${text('search')}" value="${esc(state.query)}" placeholder="${text('searchPlaceholder')}" autocomplete="off"></label>
      ${button(text('manageFolders'), 'manage', '', 'model-header-manage')}${button(ct(state.selectionMode ? 'Done' : 'Select', state.selectionMode ? '완료' : '선택'), 'selection-mode').replace('<button ', `<button aria-pressed="${state.selectionMode}" `)}${views}
    </div>`;
  }

  function pagination() {
    const more = state.items.length && state.listError
      ? button(tr('retry'), 'retry-list', '', 'subtle', state.listLoading)
      : state.items.length < state.total
        ? button(tr(state.listLoading ? 'loading' : 'loadMore'), 'load-more', '', 'subtle', state.listLoading) : '';
    return `<div class="model-pagination"><span role="status" aria-live="polite">
      ${text('loadedModels', { count: state.items.length.toLocaleString(locale()), total: state.total.toLocaleString(locale()) })}
    </span><div class="toolbar">${more}</div></div>`;
  }

  function quickPreview() {
    const item=state.detail||state.items.find(row=>row.id===state.selected);if(!state.quickView||!state.selected||!item)return '';
    const words=(Array.isArray(item.triggerWords)?item.triggerWords:[]).filter(word=>typeof word==='string'&&word.trim()).slice(0,16);
    const related=state.related,images=(related?.items||[]).slice(0,4),remote=item.civitai||{},synced=remote.status==='matched'||item.synced===true;
    const safeImage=value=>typeof value==='string'&&value.startsWith('/api/')&&!value.includes('..')?value:'';
    return `<aside class="model-quick" data-model-quick data-model-id="${esc(item.id)}"><header><h2>${ct('Quick preview','빠른 보기')}</h2>${button(ct('Close','닫기'),'close-quick')}</header><div class="model-quick-scroll"><div class="model-quick-visual">${preview(item,true)}</div><div class="model-quick-copy"><h3>${esc(modelTitle(item))}</h3><div class="model-quick-chips"><span>${esc(groupLabel(browseGroup(item)))}</span><span>${esc(familyBadgeLabel(item))}</span>${synced?`<span class="is-linked">${ct('Civitai linked','Civitai 연결됨')}</span>`:''}</div>${state.detailLoading?`<p class="model-section-note" role="status">${text('loadingModels')}</p>`:''}${state.detailError?`${alert(state.detailError)}${button(tr('retry'),'retry-detail')}`:''}${words.length?`<section><h4>${text('triggerWords')}</h4><div class="model-quick-words">${words.map(word=>`<span>${esc(word)}</span>`).join('')}</div></section>`:''}${!isModelPackage(item)?`<section class="model-quick-related"><h4>${text('localGalleryImages')}<small>${related?Number(related.total)||0:''}</small></h4>${state.relatedLoading&&!related?`<p class="model-section-note" role="status">${text('loadingRelated')}</p>`:images.length?`<div>${images.map(image=>{const url=safeImage(image.thumbnailUrl||image.previewUrl);return `<button type="button" data-m-action="related-image" data-value="${esc(image.id)}" aria-label="${esc(image.file||ct('Open image','이미지 열기'))}" title="${esc(image.file||'')}">${url?`<img src="${esc(url)}" alt="" loading="lazy" data-related-preview>`:icon('image')}</button>`;}).join('')}</div>`:`<p class="model-section-note">${text('noRelatedImages')}</p>`}${state.relatedError?`${alert(state.relatedError)}${button(tr('retry'),'retry-related')}`:''}</section>`:''}<dl class="model-quick-facts"><div><dt>${ct('File','파일')}</dt><dd title="${esc(item.file||'')}">${esc(item.file||'—')}</dd></div><div><dt>${ct('Size','크기')}</dt><dd>${esc(formatBytes(item.sizeBytes))}</dd></div>${item.modifiedAt?`<div><dt>${ct('Modified','수정일')}</dt><dd>${esc(formatDate(item.modifiedAt))}</dd></div>`:''}<div><dt>${ct('Status','상태')}</dt><dd>${esc(itemStatus(item))}</dd></div>${item.sha256?`<div><dt>SHA256</dt><dd title="${esc(item.sha256)}">${esc(item.sha256.slice(0,16))}…</dd></div>`:''}</dl></div></div><footer class="model-quick-actions">${button(ct('Open details','상세 열기'),'quick-details')}${words.length?button(text('usePrompt'),'triggers'):''}</footer></aside>`;
  }

  function renderBrowser() {
    const hidden = state.selected&&!state.quickView ? 'hidden inert' : '';
    let contents;
    if (!state.sourcesLoaded && !state.items.length) {
      contents = `<div class="empty-state" role="status">${icon('rotate-ccw')}<h2>${text('checkingFolders')}</h2></div>`;
    } else if (!state.sourceError && !state.listError && !state.listLoading && !viewFiltered() && !state.sources.length && !state.items.length) {
      contents = `<section class="model-onboarding"><div class="model-onboarding-icon">${icon('folder')}</div>
          <span class="eyebrow">AWIW / MODELS</span><h2>${text('onboardingTitle')}</h2><p>${text('onboardingHint')}</p>
          <div class="model-empty-actions">${button(icon('plus') + text('registerFolder'), 'manage', '', 'primary')}${button(tr('registerLater'), 'open-composer')}</div>
          <p class="small muted">${text('originalsSafe')}</p><p class="small muted">${text('registerLaterHelp')}</p></section>`;
    } else {
      contents = cards();
    }
    const source = state.sources.find(item => item.id === state.sourceId);
    const purpose = state.facets.purposes?.find(item => item.id === state.purpose);
    const scope = source ? modelFolderContext(source, state.folder) : state.purpose && state.purpose !== 'all' ? purposeLabel(state.purpose, purpose?.label) : state.group !== 'all' ? groupLabel(state.group) : tr('allRegistered');
    const results = `<section class="asset-results" data-asset-list-region="models" aria-label="${text('modelsList')}" aria-busy="${state.listLoading}">
          <div class="asset-browse-controls"><strong class="model-list-scope" title="${esc(scope)}${state.base!=='all'?' · '+esc(state.base):''}">${esc(scope)}${state.base!=='all'?' · '+esc(state.base):''}<small>${Number(state.total).toLocaleString(locale())}</small></strong>${listToolbar()}${filters()}</div>${selectionBar()}
          <div class="model-list-error">${state.items.length ? alert(state.listError) : ''}</div>
          <div class="asset-library-scroll" tabindex="0" role="region" aria-label="${text('modelsList')}">
            <div class="asset-grid model-view-${state.view}">${contents}</div>
          </div>
          <footer class="asset-list-footer"><div class="results-meta" title="${esc(scope)}${state.base !== 'all' ? ' / ' + esc(state.base) : ''}"><span>${esc(scope)}${state.base !== 'all' ? ' / ' + esc(state.base) : ''}</span></div>${pagination()}</footer>
        </section>`;
    return `<div class="model-browser-view" ${hidden}>${sourceStatus()}
      <div class="asset-browser" data-model-quick-open="${Boolean(state.quickView&&state.selected)}" ${hidden} ${navigation.layoutAttributes()}>${scopeNavigation()}${navigation.renderResizeGap({id:'models-navigation'})}${results}${quickPreview()}</div>
    </div>`;
  }

  return { renderBrowser };
}
