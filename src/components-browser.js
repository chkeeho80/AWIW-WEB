import { serverMessage } from './api-messages.js';
import { getLocale } from './i18n.js';

// The browser only renders library records. Registration, selection and file
// operations stay in the Components controller.
export function createComponentBrowserView({ state, kinds, esc, text, tr, number, typeLabel, button, option, bytes, hashState, icon, navigation, selectionMissing = () => false }) {
  const fileName = item => item.file || item.displayName || item.name || '—';
  const availability = item => item.availability === 'available' ? 'available' : item.availability === 'missing' ? 'missing' : 'unverified';
  const availabilityKey = item => ({ available: 'availableFile', missing: 'missing', unverified: 'unverifiedFile' })[availability(item)];
  const hashReady = item => item.hashStatus === 'ready' && /^[a-f\d]{64}$/i.test(item.hash || '');
  const sourceFor = item => state.sources.find(source => source.id === item.sourceId);
  const sourceLabel = source => source?.path || source?.name || source?.id || '—';
  const kindOf = item => item.componentKind || item.kind || '';
  const baseOf = item => item.base && item.base !== 'Unknown' ? item.base : '';
  const dot = kind => `<span class="cx-dot" data-c-dot="${esc(kind)}" aria-hidden="true"></span>`;
  const segments = value => String(value || '').replaceAll('\\', '/').split('/').filter(Boolean);

  function filePath(item) {
    if (item.path) return item.path;
    const source = state.sources.find(source => source.id === item.sourceId);
    return [source?.path, item.folder, item.file].filter(Boolean).join('/');
  }

  function kindNavigation() {
    const facets = state.facets.kinds || [];
    const total = facets.length ? facets.reduce((sum, facet) => sum + (Number(facet.count) || 0), 0) : state.total;
    const navigationItem = (kind, label, count) => `<button type="button" class="components-kind-button${state.kind === kind ? ' is-active' : ''}" data-asset-navigation-item data-c-kind="${esc(kind)}" data-c-action="kind" data-value="${esc(kind)}" aria-pressed="${state.kind === kind}">${kind === 'all' ? '' : dot(kind)}<span>${esc(label)}</span><span class="components-kind-count">${number(count)}</span></button>`;
    return `<nav class="components-kinds" data-c-scroll="component-kinds" aria-label="${text('kindNavigation')}">${navigationItem('all', tr('allComponents'), total)}<div class="components-kind-list">${kinds.map(kind => navigationItem(kind, typeLabel(kind), facets.find(facet => facet.id === kind)?.count || 0)).join('')}</div></nav>`;
  }

  // Registered folders read as a tree by drive: the folder's own name, with the
  // two folders above it as a quiet hint and the full path on hover.
  function folderNavigation() {
    if (!state.sources.length) return '';
    const drives = new Map();
    for (const source of state.sources) {
      const count = Number(source.componentCount ?? source.modelCount);
      if (!(count > 0) && state.sourceId !== source.id) continue;
      const parts = segments(sourceLabel(source)), drive = /^[a-z]:$/i.test(parts[0] || '') ? parts[0].toUpperCase() : parts[0] || '—';
      if (!drives.has(drive)) drives.set(drive, []);
      drives.get(drive).push({ source, count, parts });
    }
    if (!drives.size) return '';
    const sourceButton = ({ source, count, parts }) => {
      const name = parts.at(-1) || sourceLabel(source), hint = parts.slice(Math.max(1, parts.length - 3), -1).join(' / ');
      return `<button type="button" class="components-source-button${state.sourceId === source.id ? ' is-active' : ''}" data-asset-navigation-item data-c-action="source" data-value="${esc(source.id)}" aria-pressed="${state.sourceId === source.id}" title="${esc(sourceLabel(source))}"><span class="cx-folder"><span>${esc(name)}</span>${hint ? `<small>${esc(hint)}</small>` : ''}</span>${Number.isFinite(count) ? `<span class="components-kind-count">${number(count)}</span>` : ''}</button>`;
    };
    return `<nav class="components-registered-folders" aria-label="${text('registeredFolders')}"><h3>${text('registeredFolders')}</h3>${[...drives].map(([drive, entries]) => `<details class="cx-drive" open><summary><span>${esc(drive)}</span><span class="components-kind-count">${number(entries.reduce((sum, entry) => sum + (entry.count || 0), 0))}</span></summary>${entries.sort((a, b) => sourceLabel(a.source).localeCompare(sourceLabel(b.source))).map(sourceButton).join('')}</details>`).join('')}</nav>`;
  }

  // Only what needs a look is said in a row: a missing file or a hash that is
  // not ready. A ready file says nothing.
  function issue(item) {
    if (availability(item) === 'missing') return { key: 'missing', tone: 'missing' };
    if (availability(item) !== 'available') return { key: 'unverified', tone: 'unverified' };
    const hash = hashState(item);
    if (hash === 'hashing') return { key: 'hashing', tone: 'active' };
    if (hash === 'hashError') return { key: 'error', tone: 'attention' };
    if (hash === 'hashPending') return { key: 'pending', tone: 'pending' };
    return null;
  }

  function row(item, grouped) {
    const name = fileName(item), selected = item.id === state.selectedId, checked = state.selectedIds?.has(item.id), problem = issue(item), base = baseOf(item);
    const folder = item.folder ? String(item.folder).replaceAll('\\', '/') : '';
    const facts = [grouped ? '' : typeLabel(kindOf(item)), folder].filter(Boolean).map(value => `<span>${esc(value)}</span>`).join('');
    return `<li class="cx-row${selected && !state.selectionMode ? ' is-selected' : ''}${checked ? ' is-batch-selected' : ''}" data-c-row="${esc(item.id)}" data-c-availability="${availability(item)}" data-c-kind="${esc(kindOf(item))}">${state.selectionMode ? `<label class="components-item-selection"><input type="checkbox" data-c-select-item="${esc(item.id)}" aria-label="${text('selectComponent', { name })}"${checked ? ' checked' : ''}></label>` : ''}<button type="button" class="cx-row-button" data-c-action="select" data-value="${esc(item.id)}" aria-pressed="${state.selectionMode ? !!checked : selected}" aria-label="${text('selectComponent', { name })}">${dot(kindOf(item))}<span class="cx-main"><strong title="${esc(name)}">${esc(name)}</strong>${base || facts ? `<small>${base ? `<span class="cx-base">${esc(base)}</span>` : ''}${facts}</small>` : ''}</span>${problem ? `<span class="cx-issue" data-c-issue="${problem.tone}">${text('issue.' + problem.key)}</span>` : ''}<span class="cx-size">${esc(bytes(item.sizeBytes))}</span></button></li>`;
  }

  function list() {
    if (state.loading && !state.loaded) return `<div class="components-empty" role="status"><h2>${text('loading')}</h2></div>`;
    if (state.error && !state.items.length) return `<div class="components-empty"><h2>${text('failedList')}</h2><p role="alert">${esc(serverMessage(state.error))}</p>${button('refresh', tr('retry'))}</div>`;
    if (!state.items.length) {
      const filtered = state.query || state.kind !== 'all' || state.sourceId !== 'all' || state.status && state.status !== 'all';
      return `<div class="components-empty">${icon(filtered ? 'search' : 'box')}<h2>${text(filtered ? 'noResults' : 'emptyTitle')}</h2><p>${text(filtered ? 'noResultsHelp' : 'emptyHelp')}</p>${button(filtered ? 'reset' : 'manage', tr(filtered ? 'reset' : 'folders'), { primary: !filtered })}</div>`;
    }
    // Sorted by name across every type, the list reads in type sections; a
    // date order or a single type stays one list.
    const grouped = state.kind === 'all' && String(state.sort || 'name').startsWith('name');
    if (!grouped) return `<ul class="cx-list" aria-label="${text('title')}">${state.items.map(item => row(item, false)).join('')}</ul>`;
    const groups = new Map([...kinds, ''].map(kind => [kind, []]));
    for (const item of state.items) (groups.get(kindOf(item)) || groups.get('')).push(item);
    const facets = state.facets.kinds || [];
    return [...groups].filter(([, items]) => items.length).map(([kind, items]) => `<section class="cx-group" data-c-kind="${esc(kind)}" aria-label="${esc(kind ? typeLabel(kind) : tr('allComponents'))}"><h3 class="cx-group-head">${dot(kind)}<span>${esc(kind ? typeLabel(kind) : '—')}</span><span class="cx-group-count">${number(facets.find(facet => facet.id === kind)?.count || items.length)}</span></h3><ul class="cx-list">${items.map(item => row(item, true)).join('')}</ul></section>`).join('');
  }

  function selectionBar() {
    if (!state.selectionMode) return '';
    return `<div class="components-selection-bar" aria-label="${text('selectItems')}"><strong role="status">${text('selectedCount', { count: number(state.selectedIds.size) })}</strong><div class="components-buttons">${button('select-loaded', tr('selectLoaded'), { disabled: state.loading || !state.items.length })}${button('clear-selection', tr('clearSelection'), { disabled: !state.selectedIds.size })}${button('batch-remove-records', tr('removeRecords'), { disabled: !selectionMissing(), aria: tr('removeRecords') })}</div>${!selectionMissing() && state.selectedIds.size ? `<small>${text('missingSelectionHelp')}</small>` : ''}</div>`;
  }

  function folderFilter() {
    if (state.sources.length === 1) return `<div class="components-source-summary"><span class="asset-control-label sr-only">${text('location')}</span><span title="${esc(state.sources[0].path || state.sources[0].name)}">${esc(state.sources[0].path || state.sources[0].name)}</span></div>`;
    return `<label class="components-source-filter"><span class="asset-control-label sr-only">${text('location')}</span><select data-c-field="sourceId" aria-label="${text('location')}">${option('all', tr('allFolders'), state.sourceId)}${state.sources.map(source => option(source.id, source.path || source.name || source.id, state.sourceId)).join('')}</select></label>`;
  }

  function toTopButton() {
    const label = tr('toTop'), shown = !!state.toTopShown;
    return `<button type="button" class="gallery-to-top cx-to-top" data-c-action="to-top" data-shown="${shown}" aria-label="${esc(label)}" title="${esc(label)}"${shown ? '' : ' tabindex="-1" aria-hidden="true"'}>${icon('chevron-up')}<span>${esc(label)}</span></button>`;
  }

  function library() {
    const status = state.status || 'all', sort = state.sort || 'name';
    const notices = state.error && state.items.length ? `<div class="components-notice" role="alert">${esc(serverMessage(state.error))}</div>` : '';
    const more = state.items.length < state.total;
    return `<section class="components-library" aria-labelledby="components-library-title"><div class="components-library-search"><label class="components-search search-field"><span class="sr-only">${text('search')}</span>${icon('search')}<input type="search" data-c-field="query" value="${esc(state.query)}" placeholder="${text('search')}" autocomplete="off"></label></div><header class="components-toolbar asset-region-header asset-browse-controls"><div class="components-library-toolbar asset-library-toolbar"><h2 id="components-library-title">${state.kind === 'all' ? text('allComponents') : esc(typeLabel(state.kind))}</h2><span class="components-library-count">${number(state.total)}</span></div><div class="components-filters asset-library-filters">${folderFilter()}<label class="components-status-filter"><span class="asset-control-label sr-only">${text('state')}</span><select data-c-field="status" aria-label="${text('state')}">${['all', 'available', 'missing', 'unverified'].map(value => option(value, tr('status.' + value), status)).join('')}</select></label><label class="components-sort-filter"><span class="asset-control-label sr-only">${text('sort')}</span><select data-c-field="sort" aria-label="${text('sort')}">${['name', 'name-desc', 'recent', 'oldest'].map(value => option(value, tr('sort.' + value), sort)).join('')}</select></label></div>${button('selection-mode', tr(state.selectionMode ? 'doneSelecting' : 'selectItems'))}</header>${selectionBar()}${notices ? `<div class="components-library-status">${notices}</div>` : ''}<div class="cx-scroll-frame"><div class="cx-scroll" aria-busy="${state.loading}" data-components-list data-c-scroll="component-files" tabindex="0" aria-label="${text('title')}">${list()}${more ? `<p class="cx-more" role="status" aria-live="polite">${text('loadedRange', { loaded: number(state.items.length), total: number(state.total) })}</p>` : ''}</div>${toTopButton()}</div></section>`;
  }

  // The models in the library that load with this file, read from its
  // recorded base; an unknown base is said plainly instead of guessed.
  function worksWith(item) {
    const entry = state.worksWith?.id === item.id ? state.worksWith : null, base = baseOf(item);
    let body;
    if (!base) body = `<p class="cx-note">${text(kindOf(item) === 'upscaler' ? 'worksWithAny' : 'worksWithUnknown')}</p>`;
    else if (!entry || entry.loading) body = `<p class="cx-note" role="status">${text('worksWithLoading')}</p>`;
    else if (entry.error) body = `<p class="cx-note" role="alert">${text('worksWithFailed')}</p>`;
    else {
      const data = entry.data || {}, models = data.models || [], shown = models.slice(0, 8);
      const stem = value => String(value || '').replace(/.(safetensors|gguf|ckpt|pt|pth|bin|sft)$/i, '');
      const rows = shown.map(model => `<li><button type="button" class="cx-model" data-c-action="open-model" data-value="${esc(model.id)}" aria-label="${text('worksWithOpen', { name: model.name || model.file })}"${model.availability === 'missing' ? ' data-c-availability="missing"' : ''}><span class="cx-model-name" title="${esc(model.file || model.name)}">${esc(stem(model.file || model.name))}</span><small title="${esc(model.name || '')}">${esc([model.family, model.name && stem(model.name) !== stem(model.file) ? model.name : ''].filter(Boolean).join(' · '))}</small></button></li>`).join('');
      const extra = (data.modelTotal || models.length) - shown.length;
      body = `${models.length ? `<ul class="cx-models">${rows}</ul>${extra > 0 ? `<p class="cx-note">${text('worksWithMore', { count: number(extra) })}</p>` : ''}` : `<p class="cx-note">${text('worksWithNone', { base })}</p>`}${data.loraCount ? `<p class="cx-loras">${text('worksWithLoras', { count: number(data.loraCount) })}</p>` : ''}`;
    }
    return `<section class="cx-section cx-works"><h4>${text('worksWith')}</h4>${body}</section>`;
  }

  function hashes(item) {
    const ready = hashReady(item), available = availability(item) === 'available', cached = ready && !available;
    const short = ready ? `${item.hash.slice(0, 12)}…${item.hash.slice(-10)}` : '';
    const others = (item.hashes || []).filter(hash => hash?.digest && hash.status === 'ready');
    return `<section class="cx-section cx-hash components-identity"><h4>${text('fingerprintTitle')}${ready ? button('copy-hash', tr('copyHash'), { value: item.id, aria: tr('copyHash') }) : ''}</h4>${ready ? `<code class="cx-hash-value components-hash-value" title="${esc(item.hash)}">${esc(short)}</code>` : `<p class="cx-note components-fingerprint-state">${text(hashState(item))}</p>`}${cached ? `<p class="cx-note">${text('cachedFingerprint')}</p>` : ''}${others.length > 1 ? `<details class="cx-fold"><summary>${text('allHashes')}</summary><dl class="cx-facts">${others.map(hash => `<dt>${esc(hash.algorithm)}</dt><dd><code>${esc(hash.digest)}</code></dd>`).join('')}</dl></details>` : ''}<p class="cx-help">${text(cached ? 'hashCachedHelp' : 'identityHelp')} <a href="#comfy/model-hub">${text('identityCompare')}</a></p></section>`;
  }

  function detail(item) {
    const name = fileName(item), path = filePath(item), base = baseOf(item), missing = availability(item) === 'missing';
    const modified = item.modifiedAt ? new Date(item.modifiedAt) : null;
    const date = modified && !Number.isNaN(modified.getTime()) ? modified.toLocaleDateString(getLocale() === 'ko' ? 'ko-KR' : 'en-US', { year: 'numeric', month: 'short', day: 'numeric' }) : '—';
    return `<article class="cx-detail" data-c-kind="${esc(kindOf(item))}" data-c-detail="${esc(item.id)}"><p class="cx-kicker">${dot(kindOf(item))}<span>${esc(typeLabel(kindOf(item)))}</span></p><h3 class="cx-title">${esc(name)}</h3><p class="cx-sub"><span${base ? '' : ' class="is-unknown"'}>${base ? text('forBase', { base }) : text('baseUnknown')}</span><span>${esc(bytes(item.sizeBytes))}</span>${availability(item) !== 'available' ? `<span class="cx-issue" data-c-issue="${missing ? 'missing' : 'pending'}" data-c-file-availability="${availability(item)}">${text(availabilityKey(item))}</span>` : ''}</p>${missing ? `<div class="cx-missing"><p>${text('recordOnly')}</p>${button('remove-record', tr('removeRecord'), { value: item.id })}</div>` : ''}${worksWith(item)}<section class="cx-section"><h4>${text('fileSection')}</h4><dl class="cx-facts"><dt>${text('size')}</dt><dd>${esc(bytes(item.sizeBytes))}</dd><dt>${text('modified')}</dt><dd>${esc(date)}</dd><dt>${text('registeredFolder')}</dt><dd title="${esc(sourceLabel(sourceFor(item)))}">${esc(segments(sourceLabel(sourceFor(item))).at(-1) || '—')}</dd></dl><code class="cx-path components-full-path">${esc(path || '—')}</code></section>${hashes(item)}</article>`;
  }

  function inspector(collapsed) {
    const item = state.items.find(item => item.id === state.selectedId);
    let content = `<p class="components-inspector-empty">${text('selectHelp')}</p>`, actions = '';
    if (item) {
      content = detail(item);
      actions = `<footer class="components-inspector-actions asset-region-footer">${button('files', tr('fileActionsShort'), { value: item.id, disabled: availability(item) !== 'available', aria: tr('fileActions', { name: fileName(item) }) })}</footer>`;
    }
    const toggleLabel = text(collapsed ? 'showInspector' : 'hideInspector');
    const toggle = location => `<button type="button" class="${location === 'header' ? 'panel-header-toggle' : 'asset-region-toggle'}" data-c-action="toggle-inspector" data-c-inspector-toggle="${location}"${collapsed === (location === 'header') ? ' hidden' : ''} aria-controls="components-inspector-content" aria-expanded="${!collapsed}" aria-label="${toggleLabel}" title="${toggleLabel}"><img class="icon" src="/public/icons/chevron-${location === 'header' ? 'right' : 'left'}.svg" alt=""></button>`;
    return `<aside class="components-inspector${item ? '' : ' is-empty'}" data-c-inspector data-c-kind="${esc(item ? kindOf(item) : '')}" data-collapsed="${collapsed}" aria-label="${text('inspectorTitle')}"><div class="components-inspector-rail asset-region-rail">${toggle('rail')}<span class="asset-region-label" data-c-inspector-label${collapsed ? '' : ' hidden'}>${text('inspectorTitle')}</span></div><div id="components-inspector-content" class="components-inspector-content"${collapsed ? ' hidden' : ''}><header class="components-region-heading asset-region-header"><h2 id="components-inspector-title">${text('inspectorTitle')}</h2>${toggle('header')}</header><div class="components-inspector-body" data-c-scroll="component-inspector" tabindex="0" aria-label="${text('inspectorTitle')}">${content}</div>${actions}</div></aside>`;
  }

  function renderBrowser({ actions = '', status = '', inspectorCollapsed = false } = {}) {
    const inspectorGap = `<div class="components-inspector-gap panel-resize-gap" data-c-inspector-gap><div class="asset-region-resize" data-c-resize-inspector role="separator" tabindex="${inspectorCollapsed ? -1 : 0}" aria-orientation="vertical" aria-label="${text('resizeInspector')}" aria-controls="components-inspector-content"${inspectorCollapsed ? ' hidden' : ''}></div></div>`;
    return `<div class="components-browser" ${navigation.layoutAttributes()}>${navigation.render({ id: 'components-navigation', label: tr('kindNavigation'), content: kindNavigation() + folderNavigation(), actions: status + actions, icon, escapeHtml: esc })}${navigation.renderResizeGap({id:'components-navigation'})}<div class="components-browser-content" data-c-inspector-collapsed="${inspectorCollapsed}">${library()}${inspectorGap}${inspector(inspectorCollapsed)}</div></div>`;
  }
  return { renderBrowser };
}
